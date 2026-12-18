import type { Server as SocketIOServer, Socket } from 'socket.io';
import type { z } from 'zod';
import {
  CALL_CLIENT_EVENTS,
  CALL_SERVER_EVENTS,
  SIGNALING_RATE_LIMITS,
  userChannel,
  type CallEndReason,
  type CallPeerSummary,
  type SignalingAck,
  type SignalingRateLimits,
} from '@kismet/realtime';
import { ERROR_CODES } from '@kismet/shared';
import {
  callAnswerInputSchema,
  callIdInputSchema,
  callIceInputSchema,
  callInviteInputSchema,
  callOfferInputSchema,
} from '@kismet/validation';
import type { AuthService } from './services/auth-service.js';
import type { CallRow, CallService } from './services/call-service.js';
import type { SessionHooks } from './services/session-hooks.js';

export interface SignalingOptions {
  /** How long a ringing call waits before it ends with `no_answer`. */
  ringTimeoutMs?: number;
  /** How long a dropped participant has to reconnect before the call ends. */
  disconnectGraceMs?: number;
  limits?: SignalingRateLimits;
  /** Called after a call row is ended (used to close the linked match record). */
  onCallEnded?: (call: CallRow) => void | Promise<void>;
  /** Called once when a call is accepted (used to record a recently-met entry). */
  onCallAccepted?: (call: CallRow) => void | Promise<void>;
}

export interface SignalingLogger {
  debug(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface SignalingDeps {
  log: SignalingLogger;
  authService: AuthService;
  callService: CallService;
  hooks: SessionHooks;
  options?: SignalingOptions;
}

export interface Signaling {
  /** Wires call signaling handlers onto an authenticated socket. */
  bindSocket(socket: Socket): void;
  /** Re-checks every connected socket's session; ends calls of expired sessions. */
  sweepExpiredSessions(): Promise<void>;
  /** Starts ring timers and sends `call.incoming`/`call.ringing` for a created call. */
  notifyRingingCall(call: CallRow): Promise<void>;
  /** Ends a call on behalf of the matchmaking engine (for example a skip). */
  endCallFromMatch(callId: string, reason: CallEndReason): Promise<CallRow | null>;
  close(): void;
}

type Ack = (response: SignalingAck) => void;

const ok = (callId?: string): SignalingAck => (callId ? { ok: true, callId } : { ok: true });
const fail = (code: string, message: string): SignalingAck => ({
  ok: false,
  error: { code, message },
});

interface Bucket {
  events: number[];
  invites: number[];
  ice: number[];
}

/**
 * 1:1 call signaling over the authenticated Socket.IO gateway.
 *
 * Every event parses its payload with a schema from @kismet/validation, re-checks that the
 * session behind the socket is still valid, applies per-user rate limits and authorizes the
 * sender against the call record (only the two participants may signal, and each step is
 * restricted to the allowed role). Media never reaches the server: SDP and ICE candidates
 * are relayed to the other participant and are never stored.
 */
export function attachCallSignaling(io: SocketIOServer, deps: SignalingDeps): Signaling {
  const { log, authService, callService, hooks } = deps;
  const ringTimeoutMs = deps.options?.ringTimeoutMs ?? 60_000;
  const disconnectGraceMs = deps.options?.disconnectGraceMs ?? 15_000;
  const limits = deps.options?.limits ?? SIGNALING_RATE_LIMITS;

  const ringTimers = new Map<string, NodeJS.Timeout>();
  const graceTimers = new Map<string, NodeJS.Timeout>();
  const buckets = new Map<string, Bucket>();
  const socketsByUser = new Map<string, Set<string>>();
  const socketsBySession = new Map<string, Set<string>>();

  function emitToUser(userId: string, event: string, payload: unknown): void {
    io.to(userChannel(userId)).emit(event, payload);
  }

  async function notifyEnded(call: CallRow): Promise<void> {
    try {
      await deps.options?.onCallEnded?.(call);
    } catch (error) {
      log.warn({ err: error, callId: call.id }, 'Call end hook failed');
    }
  }

  function clearRingTimer(callId: string): void {
    const timer = ringTimers.get(callId);
    if (timer) {
      clearTimeout(timer);
      ringTimers.delete(callId);
    }
  }

  function clearGraceTimersForCall(callId: string): void {
    for (const [key, timer] of graceTimers) {
      if (key.startsWith(`${callId}:`)) {
        clearTimeout(timer);
        graceTimers.delete(key);
      }
    }
  }

  function clearGraceTimersForUser(userId: string): void {
    for (const [key, timer] of graceTimers) {
      if (key.endsWith(`:${userId}`)) {
        clearTimeout(timer);
        graceTimers.delete(key);
      }
    }
  }

  function hit(list: number[], windowMs: number, max: number): boolean {
    const now = Date.now();
    while (list.length > 0 && (list[0] ?? 0) <= now - windowMs) list.shift();
    if (list.length >= max) return false;
    list.push(now);
    return true;
  }

  function allow(userId: string, kind: 'event' | 'invite' | 'ice'): boolean {
    let bucket = buckets.get(userId);
    if (!bucket) {
      bucket = { events: [], invites: [], ice: [] };
      buckets.set(userId, bucket);
    }
    if (!hit(bucket.events, limits.eventsWindowMs, limits.eventsPerWindow)) return false;
    if (kind === 'invite') {
      return hit(bucket.invites, limits.invitesWindowMs, limits.invitesPerWindow);
    }
    if (kind === 'ice') {
      return hit(bucket.ice, limits.iceWindowMs, limits.icePerWindow);
    }
    return true;
  }

  async function endAndNotify(call: CallRow, reason: CallEndReason): Promise<CallRow | null> {
    const ended = await callService.endCall(call.id, reason);
    if (!ended) return null;
    clearRingTimer(ended.id);
    clearGraceTimersForCall(ended.id);
    emitToUser(ended.callerId, CALL_SERVER_EVENTS.ended, { callId: ended.id, reason });
    emitToUser(ended.calleeId, CALL_SERVER_EVENTS.ended, { callId: ended.id, reason });
    await notifyEnded(ended);
    return ended;
  }

  function scheduleRingTimeout(callId: string): void {
    clearRingTimer(callId);
    const timer = setTimeout(() => {
      ringTimers.delete(callId);
      void callService
        .getCall(callId)
        .then(async (call) => {
          if (call && call.status === 'ringing') await endAndNotify(call, 'no_answer');
        })
        .catch((error: unknown) => log.warn({ err: error, callId }, 'Ring timeout failed'));
    }, ringTimeoutMs);
    timer.unref();
    ringTimers.set(callId, timer);
  }

  async function handleSessionEnded(
    sessionId: string,
    reason: 'session_ended' | 'session_expired',
  ): Promise<void> {
    const socketIds = [...(socketsBySession.get(sessionId) ?? [])];
    let userId: string | undefined;
    for (const socketId of socketIds) {
      const socket = io.sockets.sockets.get(socketId);
      if (!socket) continue;
      userId = socket.data.userId as string;
      socket.disconnect(true);
    }
    if (!userId) return;
    clearGraceTimersForUser(userId);
    const ended = await callService.endActiveCallsForUser(userId, reason);
    for (const call of ended) {
      clearRingTimer(call.id);
      clearGraceTimersForCall(call.id);
      const otherId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(otherId, CALL_SERVER_EVENTS.ended, { callId: call.id, reason });
      await notifyEnded(call);
    }
  }

  async function emitCurrentCall(socket: Socket, userId: string): Promise<void> {
    const active = await callService.findActiveForUser(userId);
    for (const call of active) {
      const role: 'caller' | 'callee' = call.callerId === userId ? 'caller' : 'callee';
      const peerId = role === 'caller' ? call.calleeId : call.callerId;
      const peer: CallPeerSummary | null = await callService.peerFor(peerId);
      if (!peer) continue;
      if (call.status === 'ringing' && role === 'callee') {
        socket.emit(CALL_SERVER_EVENTS.incoming, {
          callId: call.id,
          from: peer,
          expiresAt: new Date(call.createdAt.getTime() + ringTimeoutMs).toISOString(),
        });
        scheduleRingTimeout(call.id);
        continue;
      }
      socket.emit(CALL_SERVER_EVENTS.active, {
        callId: call.id,
        role,
        status: call.status,
        peer,
      });
      if (call.status === 'ringing') scheduleRingTimeout(call.id);
    }
  }

  function register<Schema extends z.ZodType>(
    socket: Socket,
    event: string,
    schema: Schema,
    kind: 'none' | 'invite' | 'ice',
    handler: (userId: string, input: z.infer<Schema>) => Promise<SignalingAck>,
  ): void {
    socket.on(event, (payload: unknown, ack?: unknown) => {
      const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => undefined;
      void (async () => {
        try {
          const userId = socket.data.userId as string;
          const sessionId = socket.data.sessionId as string;
          const allowed = allow(userId, 'event') && (kind === 'none' || allow(userId, kind));
          if (!allowed) {
            return reply(
              fail(ERROR_CODES.RATE_LIMITED, 'Too many call signals. Wait a moment and try again.'),
            );
          }
          if (!(await authService.isSessionActive(sessionId))) {
            reply(fail(ERROR_CODES.UNAUTHENTICATED, 'Your session has ended. Sign in again.'));
            // Close the socket and end its call after the error ack has been queued.
            setTimeout(() => {
              void handleSessionEnded(sessionId, 'session_expired').catch((error: unknown) =>
                log.warn({ err: error }, 'Expired session cleanup failed'),
              );
            }, 100);
            return;
          }
          const parsed = schema.safeParse(payload);
          if (!parsed.success) {
            return reply(
              fail(ERROR_CODES.VALIDATION_ERROR, 'The call signal contains invalid data.'),
            );
          }
          return reply(await handler(userId, parsed.data));
        } catch (error) {
          log.error({ err: error, event }, 'Signaling handler failed');
          return reply(fail(ERROR_CODES.INTERNAL_ERROR, 'The call signal could not be processed.'));
        }
      })();
    });
  }

  async function loadAuthorizedCall(
    userId: string,
    callId: string,
    role?: 'caller' | 'callee',
  ): Promise<{ call: CallRow } | { error: SignalingAck }> {
    const call = await callService.getCall(callId);
    if (!call) return { error: fail(ERROR_CODES.NOT_FOUND, 'Call not found.') };
    if (call.callerId !== userId && call.calleeId !== userId) {
      return { error: fail(ERROR_CODES.FORBIDDEN, 'You are not a participant of this call.') };
    }
    if (role === 'caller' && call.callerId !== userId) {
      return { error: fail(ERROR_CODES.FORBIDDEN, 'Only the caller can send this signal.') };
    }
    if (role === 'callee' && call.calleeId !== userId) {
      return {
        error: fail(ERROR_CODES.FORBIDDEN, 'Only the invited member can send this signal.'),
      };
    }
    return { call };
  }

  function authorizeSocket(socket: Socket): void {
    const userId = socket.data.userId as string;
    const sessionId = socket.data.sessionId as string;
    let userSockets = socketsByUser.get(userId);
    if (!userSockets) {
      userSockets = new Set();
      socketsByUser.set(userId, userSockets);
    }
    userSockets.add(socket.id);
    let sessionSockets = socketsBySession.get(sessionId);
    if (!sessionSockets) {
      sessionSockets = new Set();
      socketsBySession.set(sessionId, sessionSockets);
    }
    sessionSockets.add(socket.id);
    clearGraceTimersForUser(userId);

    register(
      socket,
      CALL_CLIENT_EVENTS.invite,
      callInviteInputSchema,
      'invite',
      async (callerId, input) => {
        const target = await callService.findUserByUsername(input.calleeUsername);
        if (!target) return fail(ERROR_CODES.NOT_FOUND, 'That member was not found.');
        if (target.id === callerId) {
          return fail(ERROR_CODES.VALIDATION_ERROR, 'You cannot call yourself.');
        }
        const caller = await callService.peerFor(callerId);
        if (!caller) return fail(ERROR_CODES.NOT_FOUND, 'Your profile could not be loaded.');
        const permission = await callService.canCall(callerId, target.id);
        if (!permission.ok) return fail(permission.code, permission.message);
        if ((await callService.findActiveForUser(callerId)).length > 0) {
          return fail(ERROR_CODES.CONFLICT, 'You are already in a call.');
        }
        const peer = await callService.findCallablePeer(target.id);
        if (!peer) return fail(ERROR_CODES.NOT_FOUND, 'That member cannot take calls right now.');
        if ((await callService.findActiveForUser(target.id)).length > 0) {
          return fail(ERROR_CODES.CONFLICT, 'That member is already in a call.');
        }
        let call: CallRow;
        try {
          call = await callService.createCall(callerId, target.id);
        } catch (error) {
          if (error instanceof Error && error.name === 'CallBusyError') {
            return fail(ERROR_CODES.CONFLICT, 'That member is already in a call.');
          }
          if (error instanceof Error && error.name === 'CallForbiddenError') {
            return fail(ERROR_CODES.FORBIDDEN, error.message);
          }
          throw error;
        }
        scheduleRingTimeout(call.id);
        emitToUser(target.id, CALL_SERVER_EVENTS.incoming, {
          callId: call.id,
          from: caller,
          expiresAt: new Date(call.createdAt.getTime() + ringTimeoutMs).toISOString(),
        });
        return ok(call.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.accept,
      callIdInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId, 'callee');
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status === 'accepted') return ok(call.id);
        if (call.status !== 'ringing') {
          return fail(ERROR_CODES.CONFLICT, 'This call has already ended.');
        }
        const permission = await callService.canCall(call.callerId, userId);
        if (!permission.ok) {
          const ended = await endAndNotify(call, 'rejected');
          if (!ended) return fail(ERROR_CODES.CONFLICT, 'This call has already ended.');
          emitToUser(call.callerId, CALL_SERVER_EVENTS.rejected, { callId: call.id });
          return fail(permission.code, permission.message);
        }
        const updated = await callService.acceptCall(call.id, userId);
        if (!updated) return fail(ERROR_CODES.CONFLICT, 'This call has already ended.');
        clearRingTimer(call.id);
        try {
          await deps.options?.onCallAccepted?.(updated);
        } catch (error) {
          log.warn({ err: error, callId: updated.id }, 'Call accepted hook failed');
        }
        emitToUser(updated.callerId, CALL_SERVER_EVENTS.accepted, { callId: updated.id });
        return ok(updated.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.reject,
      callIdInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId, 'callee');
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status === 'ended') return ok(call.id);
        const ended = await callService.endCall(call.id, 'rejected');
        clearRingTimer(call.id);
        clearGraceTimersForCall(call.id);
        emitToUser(call.callerId, CALL_SERVER_EVENTS.rejected, { callId: call.id });
        if (ended) await notifyEnded(ended);
        return ok(call.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.cancel,
      callIdInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId, 'caller');
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status === 'ended') return ok(call.id);
        const ended = await callService.endCall(call.id, 'cancelled');
        clearRingTimer(call.id);
        clearGraceTimersForCall(call.id);
        emitToUser(call.calleeId, CALL_SERVER_EVENTS.cancelled, { callId: call.id });
        if (ended) await notifyEnded(ended);
        return ok(call.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.offer,
      callOfferInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId, 'caller');
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status !== 'accepted') {
          return fail(ERROR_CODES.CONFLICT, 'The call is not active.');
        }
        emitToUser(call.calleeId, CALL_SERVER_EVENTS.offer, {
          callId: call.id,
          from: userId,
          sdp: input.sdp,
        });
        return ok(call.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.answer,
      callAnswerInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId, 'callee');
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status !== 'accepted') {
          return fail(ERROR_CODES.CONFLICT, 'The call is not active.');
        }
        emitToUser(call.callerId, CALL_SERVER_EVENTS.answer, {
          callId: call.id,
          from: userId,
          sdp: input.sdp,
        });
        return ok(call.id);
      },
    );

    register(socket, CALL_CLIENT_EVENTS.ice, callIceInputSchema, 'ice', async (userId, input) => {
      const authorized = await loadAuthorizedCall(userId, input.callId);
      if ('error' in authorized) return authorized.error;
      const { call } = authorized;
      if (call.status !== 'accepted') {
        return fail(ERROR_CODES.CONFLICT, 'The call is not active.');
      }
      const otherId = call.callerId === userId ? call.calleeId : call.callerId;
      emitToUser(otherId, CALL_SERVER_EVENTS.ice, {
        callId: call.id,
        from: userId,
        candidate: input.candidate,
      });
      return ok(call.id);
    });

    register(
      socket,
      CALL_CLIENT_EVENTS.rejoin,
      callIdInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId);
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status !== 'accepted') {
          return fail(ERROR_CODES.CONFLICT, 'The call is not active.');
        }
        clearGraceTimersForCall(call.id);
        const otherId = call.callerId === userId ? call.calleeId : call.callerId;
        emitToUser(otherId, CALL_SERVER_EVENTS.peerRejoined, { callId: call.id, from: userId });
        return ok(call.id);
      },
    );

    register(
      socket,
      CALL_CLIENT_EVENTS.hangup,
      callIdInputSchema,
      'none',
      async (userId, input) => {
        const authorized = await loadAuthorizedCall(userId, input.callId);
        if ('error' in authorized) return authorized.error;
        const { call } = authorized;
        if (call.status === 'ended') return ok(call.id);
        const ended = await callService.endCall(call.id, 'hangup');
        if (ended) {
          clearRingTimer(ended.id);
          clearGraceTimersForCall(ended.id);
          const otherId = ended.callerId === userId ? ended.calleeId : ended.callerId;
          emitToUser(otherId, CALL_SERVER_EVENTS.ended, { callId: ended.id, reason: 'hangup' });
          await notifyEnded(ended);
        }
        return ok(call.id);
      },
    );
  }

  function handleDisconnect(socket: Socket): void {
    const userId = socket.data.userId as string;
    const sessionId = socket.data.sessionId as string;
    socketsByUser.get(userId)?.delete(socket.id);
    socketsBySession.get(sessionId)?.delete(socket.id);
    if (socketsBySession.get(sessionId)?.size === 0) socketsBySession.delete(sessionId);
    if ((socketsByUser.get(userId)?.size ?? 0) > 0) return;
    socketsByUser.delete(userId);
    void (async () => {
      const active = await callService.findActiveForUser(userId);
      for (const call of active) {
        const key = `${call.id}:${userId}`;
        if (graceTimers.has(key)) continue;
        const timer = setTimeout(() => {
          graceTimers.delete(key);
          void (async () => {
            if ((socketsByUser.get(userId)?.size ?? 0) > 0) return;
            const current = await callService.getCall(call.id);
            if (!current || current.status === 'ended') return;
            const ended = await callService.endCall(call.id, 'peer_left');
            if (!ended) return;
            clearRingTimer(ended.id);
            clearGraceTimersForCall(ended.id);
            const otherId = ended.callerId === userId ? ended.calleeId : ended.callerId;
            emitToUser(otherId, CALL_SERVER_EVENTS.ended, {
              callId: ended.id,
              reason: 'peer_left',
            });
            await notifyEnded(ended);
          })().catch((error: unknown) =>
            log.warn({ err: error, callId: call.id }, 'Disconnect grace handling failed'),
          );
        }, disconnectGraceMs);
        timer.unref();
        graceTimers.set(key, timer);
      }
    })().catch((error: unknown) => log.warn({ err: error }, 'Disconnect handling failed'));
  }

  const unsubscribe = hooks.subscribe((sessionIds) => {
    for (const sessionId of sessionIds) {
      void handleSessionEnded(sessionId, 'session_ended').catch((error: unknown) =>
        log.warn({ err: error }, 'Session revocation call cleanup failed'),
      );
    }
  });

  const sweepTimer = setInterval(() => {
    void sweepExpiredSessions().catch((error: unknown) =>
      log.warn({ err: error }, 'Session sweep failed'),
    );
  }, 15_000);
  sweepTimer.unref();

  async function sweepExpiredSessions(): Promise<void> {
    for (const sessionId of [...socketsBySession.keys()]) {
      const active = await authService.isSessionActive(sessionId);
      if (!active) await handleSessionEnded(sessionId, 'session_expired');
    }
  }

  async function notifyRingingCall(call: CallRow): Promise<void> {
    scheduleRingTimeout(call.id);
    const [callerPeer, calleePeer] = await Promise.all([
      callService.peerFor(call.callerId),
      callService.peerFor(call.calleeId),
    ]);
    const expiresAt = new Date(call.createdAt.getTime() + ringTimeoutMs).toISOString();
    if (callerPeer) {
      emitToUser(call.calleeId, CALL_SERVER_EVENTS.incoming, {
        callId: call.id,
        from: callerPeer,
        expiresAt,
      });
    }
    if (calleePeer) {
      emitToUser(call.callerId, CALL_SERVER_EVENTS.ringing, {
        callId: call.id,
        peer: calleePeer,
        expiresAt,
      });
    }
  }

  async function endCallFromMatch(callId: string, reason: CallEndReason): Promise<CallRow | null> {
    const call = await callService.getCall(callId);
    if (!call) return null;
    if (call.status === 'ended') return call;
    return endAndNotify(call, reason);
  }

  return {
    notifyRingingCall,
    endCallFromMatch,
    bindSocket(socket: Socket) {
      const userId = socket.data.userId as string;
      void socket.join(userChannel(userId));
      authorizeSocket(socket);
      void emitCurrentCall(socket, userId).catch((error: unknown) =>
        log.warn({ err: error }, 'Could not restore active call'),
      );
      socket.on('disconnect', () => handleDisconnect(socket));
    },
    sweepExpiredSessions,
    close() {
      unsubscribe();
      clearInterval(sweepTimer);
      for (const timer of ringTimers.values()) clearTimeout(timer);
      ringTimers.clear();
      for (const timer of graceTimers.values()) clearTimeout(timer);
      graceTimers.clear();
    },
  };
}
