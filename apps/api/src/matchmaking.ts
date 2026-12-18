import type { Server as SocketIOServer, Socket } from 'socket.io';
import type { z } from 'zod';
import {
  MATCHMAKING_CLIENT_EVENTS,
  MATCHMAKING_RATE_LIMITS,
  MATCHMAKING_SERVER_EVENTS,
  userChannel,
  type MatchmakingAck,
  type MatchmakingStatusPayload,
} from '@kismet/realtime';
import { ERROR_CODES } from '@kismet/shared';
import {
  matchmakingEmptyInputSchema,
  matchmakingJoinInputSchema,
  matchmakingSkipInputSchema,
} from '@kismet/validation';
import type { Database } from '@kismet/database';
import { writeAudit } from './services/audit.js';
import { callServicePeer } from './services/peer.js';
import type { AuthService } from './services/auth-service.js';
import type { CallRow } from './services/call-service.js';
import {
  MatchmakingError,
  type MatchmakingService,
  type PairOutcome,
} from './services/matchmaking-service.js';
import type { Signaling } from './signaling.js';

export interface MatchmakingLogger {
  debug(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface MatchmakingControllerOptions {
  /** Sweeper tick; tests shorten it to exercise timers quickly. */
  sweepIntervalMs?: number;
  limits?: { eventsPerWindow: number; eventsWindowMs: number };
}

export interface MatchmakingControllerDeps {
  log: MatchmakingLogger;
  db: Database;
  authService: AuthService;
  service: MatchmakingService;
  signaling: Signaling;
  options?: MatchmakingControllerOptions;
}

export interface MatchmakingController {
  bindSocket(socket: Socket): void;
  handleCallEnded(call: CallRow): Promise<void>;
  sweepNow(): Promise<void>;
  close(): void;
}

type Ack = (response: MatchmakingAck) => void;

const ok = (extra: Omit<Extract<MatchmakingAck, { ok: true }>, 'ok'> = {}): MatchmakingAck => ({
  ok: true,
  ...extra,
});
const fail = (code: string, message: string): MatchmakingAck => ({
  ok: false,
  error: { code, message },
});

function errorAck(error: MatchmakingError): MatchmakingAck {
  switch (error.code) {
    case 'ALREADY_QUEUED':
      return fail(ERROR_CODES.CONFLICT, 'You are already waiting for a match.');
    case 'ALREADY_MATCHED':
      return fail(ERROR_CODES.CONFLICT, 'You are already in a match or call.');
    case 'BUSY':
      return fail(ERROR_CODES.CONFLICT, 'That member just became unavailable. Try again.');
    case 'INELIGIBLE':
      return fail(ERROR_CODES.FORBIDDEN, error.message);
    case 'INVALID_FILTERS':
      return fail(ERROR_CODES.VALIDATION_ERROR, error.message);
    case 'SKIP_LIMIT':
      return fail(ERROR_CODES.RATE_LIMITED, error.message);
    case 'NOT_FOUND':
      return fail(ERROR_CODES.NOT_FOUND, error.message);
    default:
      return fail(ERROR_CODES.INTERNAL_ERROR, 'Matchmaking could not process the request.');
  }
}

/**
 * Socket.IO matchmaking controller. Events use the `matchmaking:*` names over the
 * authenticated Phase 3 connection; every payload is validated and returns an ack.
 *
 * Server-emitted payloads contain only match ids, call ids, shared interest names,
 * a common language code and the same minimal peer summary used by call signaling.
 * No emails or private profile fields are ever emitted or logged.
 */
export function attachMatchmaking(
  io: SocketIOServer,
  deps: MatchmakingControllerDeps,
): MatchmakingController {
  const { log, db, authService, service, signaling } = deps;
  const sweepIntervalMs = deps.options?.sweepIntervalMs ?? 1000;
  const limits = deps.options?.limits ?? MATCHMAKING_RATE_LIMITS;

  const buckets = new Map<string, number[]>();
  const socketsByUser = new Map<string, Set<string>>();
  let sweeping = false;
  let closed = false;

  function emitToUser(userId: string, event: string, payload: unknown): void {
    io.to(userChannel(userId)).emit(event, payload);
  }

  function allow(userId: string): boolean {
    const now = Date.now();
    let list = buckets.get(userId);
    if (!list) {
      list = [];
      buckets.set(userId, list);
    }
    while (list.length > 0 && (list[0] ?? 0) <= now - limits.eventsWindowMs) list.shift();
    if (list.length >= limits.eventsPerWindow) return false;
    list.push(now);
    return true;
  }

  async function audit(
    actorId: string | null,
    action: string,
    entityType: string,
    entityId: string | null,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await writeAudit(db, {
      actorId,
      action,
      entityType,
      entityId: entityId ?? undefined,
      metadata,
    });
  }

  async function handlePairOutcome(pair: PairOutcome): Promise<void> {
    for (const entry of pair.payloads) {
      emitToUser(entry.userId, MATCHMAKING_SERVER_EVENTS.matched, entry.payload);
    }
    await audit(pair.call.callerId, 'matchmaking.match', 'match', pair.matchId, {
      callId: pair.callId,
      mode: pair.mode,
    });
    try {
      await signaling.notifyRingingCall(pair.call);
    } catch (error) {
      log.warn({ err: error, matchId: pair.matchId }, 'Could not announce matchmaking call');
    }
  }

  async function emitMatchEnded(
    match: { id: string; callId: string | null; userAId: string; userBId: string },
    outcome: string,
  ): Promise<void> {
    const payload = { matchId: match.id, callId: match.callId, outcome };
    emitToUser(match.userAId, MATCHMAKING_SERVER_EVENTS.ended, payload);
    emitToUser(match.userBId, MATCHMAKING_SERVER_EVENTS.ended, payload);
  }

  async function handleCallEnded(call: CallRow): Promise<void> {
    const outcome = service.outcomeForCall(call);
    const match = await service.markMatchEndedByCall(call.id, outcome);
    if (!match) return;
    await emitMatchEnded(match, outcome);
    await audit(match.userAId, 'matchmaking.end', 'match', match.id, {
      callId: call.id,
      outcome,
    });
  }

  function register<Schema extends z.ZodType>(
    socket: Socket,
    event: string,
    schema: Schema,
    handler: (userId: string, input: z.infer<Schema>, ack: Ack) => Promise<MatchmakingAck>,
  ): void {
    socket.on(event, (payload: unknown, ack?: unknown) => {
      const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => undefined;
      void (async () => {
        try {
          const userId = socket.data.userId as string;
          const sessionId = socket.data.sessionId as string;
          if (!allow(userId)) {
            return reply(
              fail(ERROR_CODES.RATE_LIMITED, 'Too many matchmaking requests. Wait a moment.'),
            );
          }
          if (!(await authService.isSessionActive(sessionId))) {
            return reply(
              fail(ERROR_CODES.UNAUTHENTICATED, 'Your session has ended. Sign in again.'),
            );
          }
          const parsed = schema.safeParse(payload);
          if (!parsed.success) {
            return reply(
              fail(ERROR_CODES.VALIDATION_ERROR, 'The matchmaking request contains invalid data.'),
            );
          }
          return reply(await handler(userId, parsed.data, reply));
        } catch (error) {
          if (error instanceof MatchmakingError) return reply(errorAck(error));
          log.error({ err: error, event }, 'Matchmaking handler failed');
          return reply(
            fail(ERROR_CODES.INTERNAL_ERROR, 'Matchmaking could not process the request.'),
          );
        }
      })();
    });
  }

  function authorizeSocket(socket: Socket): void {
    const userId = socket.data.userId as string;
    let set = socketsByUser.get(userId);
    if (!set) {
      set = new Set();
      socketsByUser.set(userId, set);
    }
    set.add(socket.id);
    void service.setQueueDisconnected(userId, false).catch(() => undefined);

    register(
      socket,
      MATCHMAKING_CLIENT_EVENTS.join,
      matchmakingJoinInputSchema,
      async (user, input) => {
        const filters = input.filters ?? {};
        const result = await service.join(user, filters);
        await audit(user, 'matchmaking.join', 'matchmaking', user, {
          mode: result.filters.topic
            ? 'topic'
            : result.filters.sharedInterests
              ? 'interest'
              : result.filters.language
                ? 'language'
                : result.filters.region !== 'any'
                  ? 'region'
                  : 'random',
          region: result.filters.region,
          widenIfWaiting: result.filters.widenIfWaiting,
        });
        if (result.pair) {
          await handlePairOutcome(result.pair);
          return ok({ state: result.status });
        }
        emitToUser(user, MATCHMAKING_SERVER_EVENTS.queued, result.status);
        return ok({ state: result.status });
      },
    );

    register(socket, MATCHMAKING_CLIENT_EVENTS.leave, matchmakingEmptyInputSchema, async (user) => {
      const state = await service.leave(user);
      await audit(user, 'matchmaking.leave', 'matchmaking', user);
      emitToUser(user, MATCHMAKING_SERVER_EVENTS.left, state);
      return ok({ state });
    });

    register(
      socket,
      MATCHMAKING_CLIENT_EVENTS.status,
      matchmakingEmptyInputSchema,
      async (user) => {
        const state = await service.getStatus(user);
        if (state.state === 'matched' && state.matchId) {
          // Reconnected members get their active match details again; call.active restores the call.
          const match = await service.getMatchRow(state.matchId);
          if (match && match.status === 'active') {
            const call = state.callId ? await service.getCall(state.callId) : null;
            if (call) {
              const otherId = call.callerId === user ? call.calleeId : call.callerId;
              const peer = await callServicePeer(db, otherId);
              if (peer) {
                emitToUser(user, MATCHMAKING_SERVER_EVENTS.matched, {
                  matchId: match.id,
                  callId: call.id,
                  role: call.callerId === user ? 'caller' : 'callee',
                  mode: match.kind,
                  peer,
                  sharedInterests: [],
                  commonLanguage: null,
                  filters: service.filtersFromMatch(
                    {
                      matchId: match.id,
                      callId: match.callId,
                      userAId: match.userAId,
                      userBId: match.userBId,
                      filters: (match.filters ?? {}) as Record<string, unknown>,
                      expiresAt: match.expiresAt,
                    },
                    user,
                  ),
                  expiresAt: (match.expiresAt ?? new Date()).toISOString(),
                });
              }
            }
          }
        }
        emitToUser(user, MATCHMAKING_SERVER_EVENTS.status, state);
        return ok({ state });
      },
    );

    register(socket, MATCHMAKING_CLIENT_EVENTS.widen, matchmakingEmptyInputSchema, async (user) => {
      const result = await service.widen(user);
      if (result.pair) {
        await handlePairOutcome(result.pair);
        return ok({ state: result.status });
      }
      emitToUser(user, MATCHMAKING_SERVER_EVENTS.queued, result.status);
      return ok({ state: result.status });
    });

    register(
      socket,
      MATCHMAKING_CLIENT_EVENTS.skip,
      matchmakingSkipInputSchema,
      async (user, input) => {
        const active = await service.activeMatch(user);
        if (!active || active.matchId !== input.matchId) {
          return fail(ERROR_CODES.NOT_FOUND, 'That match is no longer active.');
        }
        const skipCheck = await service.consumeSkip(user);
        if (!skipCheck.allowed) {
          return fail(
            ERROR_CODES.RATE_LIMITED,
            `You reached the daily skip limit (${skipCheck.limit}). Try again tomorrow.`,
          );
        }
        const filters = service.filtersFromMatch(active, user);
        const ended = await service.markMatchEnded(active.matchId, 'skipped', user);
        if (ended && active.callId) {
          await signaling.endCallFromMatch(active.callId, 'skipped');
        }
        if (ended) {
          await emitMatchEnded(ended.row, 'skipped');
          await audit(user, 'matchmaking.skip', 'match', active.matchId, {
            callId: active.callId,
            skippedToday: skipCheck.count,
          });
        }
        let requeued: boolean;
        let state: MatchmakingStatusPayload;
        try {
          const result = await service.join(user, filters);
          if (result.pair) await handlePairOutcome(result.pair);
          else emitToUser(user, MATCHMAKING_SERVER_EVENTS.queued, result.status);
          state = result.status;
          requeued = true;
        } catch (error) {
          if (error instanceof MatchmakingError) {
            state = await service.getStatus(user);
            requeued = false;
          } else {
            throw error;
          }
        }
        return ok({ state, requeued, skippedToday: skipCheck.count, skipLimit: skipCheck.limit });
      },
    );
  }

  function handleDisconnect(socket: Socket): void {
    const userId = socket.data.userId as string;
    const set = socketsByUser.get(userId);
    set?.delete(socket.id);
    if (set && set.size > 0) return;
    socketsByUser.delete(userId);
    void service
      .setQueueDisconnected(userId, true)
      .catch((error: unknown) =>
        log.warn({ err: error }, 'Could not mark queue member disconnected'),
      );
  }

  async function sweepNow(): Promise<void> {
    if (sweeping || closed) return;
    sweeping = true;
    try {
      // 1. Stale matches expire.
      const stale = await service.sweepExpiredMatches();
      for (const match of stale) {
        if (match.callId) {
          try {
            await signaling.endCallFromMatch(match.callId, 'expired');
          } catch (error) {
            log.warn({ err: error, matchId: match.matchId }, 'Could not expire match call');
          }
        }
        const expired = await service.expireMatch(match.matchId);
        if (expired) {
          await emitMatchEnded(
            {
              id: match.matchId,
              callId: match.callId,
              userAId: match.userAId,
              userBId: match.userBId,
            },
            'expired',
          );
          await audit(match.userAId, 'matchmaking.expire', 'match', match.matchId, {});
        }
      }

      // 2. Queue timeouts.
      for (const entry of await service.sweepQueueTimeouts()) {
        emitToUser(entry.userId, MATCHMAKING_SERVER_EVENTS.timeout, { reason: 'timeout' });
        emitToUser(entry.userId, MATCHMAKING_SERVER_EVENTS.status, { state: 'idle' });
        await audit(entry.userId, 'matchmaking.timeout', 'matchmaking', entry.userId, {});
      }

      // 3. Members who dropped and did not return within the grace window leave the queue.
      for (const userId of await service.sweepDisconnected()) {
        await audit(userId, 'matchmaking.leave', 'matchmaking', userId, { reason: 'disconnect' });
      }

      // 4. Auto-widen long waiters and try to pair them.
      for (const pair of await service.sweepAutoWiden()) {
        await handlePairOutcome(pair);
      }

      // 5. Honest no-match notice for restrictive filters.
      for (const notice of await service.sweepNoMatchNotice()) {
        emitToUser(notice.userId, MATCHMAKING_SERVER_EVENTS.noMatch, {
          since: notice.since,
          suggestion: 'widen_or_wait',
          message: 'No match right now. Keep waiting or widen your filters.',
        });
        await audit(notice.userId, 'matchmaking.no_match_notice', 'matchmaking', notice.userId, {});
      }

      // 6. Push live position and wait estimates to everyone still waiting.
      for (const userId of await service.queuedUserIds()) {
        const state = await service.getStatus(userId);
        if (state.state === 'queued') emitToUser(userId, MATCHMAKING_SERVER_EVENTS.status, state);
      }
    } catch (error) {
      log.warn({ err: error }, 'Matchmaking sweep failed');
    } finally {
      sweeping = false;
    }
  }

  const timer = setInterval(() => {
    void sweepNow();
  }, sweepIntervalMs);
  timer.unref();

  return {
    bindSocket(socket: Socket) {
      authorizeSocket(socket);
      socket.on('disconnect', () => handleDisconnect(socket));
    },
    handleCallEnded,
    sweepNow,
    close() {
      closed = true;
      clearInterval(timer);
      buckets.clear();
      socketsByUser.clear();
    },
  };
}
