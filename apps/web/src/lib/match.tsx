import { useCallback, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  CALL_SERVER_EVENTS,
  MATCHMAKING_CLIENT_EVENTS,
  MATCHMAKING_SERVER_EVENTS,
  type MatchmakingAck,
  type MatchmakingMatchedPayload,
  type MatchmakingStatusPayload,
} from '@kismet/realtime';
import { useAuth } from './auth';
import { MatchContext, type MatchContextValue } from './match-context';
import { initialMatchState, matchReducer, type MatchState } from './match-engine';

/**
 * Owns matchmaking state and a dedicated authenticated Socket.IO connection.
 * Call signaling stays on the Phase 3 CallProvider socket; both sockets join the
 * same per-user channel, so call.ringing/call.incoming open the existing call UI.
 */
export function MatchProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const userId = me?.user.id ?? null;
  return (
    <MatchSession key={userId ?? 'signed-out'} userId={userId}>
      {children}
    </MatchSession>
  );
}

function MatchSession({ children, userId }: { children: ReactNode; userId: string | null }) {
  const [state, dispatch] = useReducer(matchReducer, initialMatchState);
  const socketRef = useRef<Socket | null>(null);
  const stateRef = useRef<MatchState>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const emit = useCallback(
    (event: string, payload: unknown): Promise<MatchmakingAck> =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({
            ok: false,
            error: {
              code: 'UNAVAILABLE',
              message: 'Not connected to matchmaking. Check your connection and try again.',
            },
          });
          return;
        }
        socket
          .timeout(8000)
          .emit(event, payload, (error: Error | null, response: MatchmakingAck | undefined) => {
            if (error) {
              resolve({
                ok: false,
                error: { code: 'TIMEOUT', message: 'Matchmaking did not answer. Try again.' },
              });
            } else if (!response) {
              resolve({
                ok: false,
                error: { code: 'INVALID_RESPONSE', message: 'Unexpected answer from matchmaking.' },
              });
            } else {
              resolve(response);
            }
          });
      }),
    [],
  );

  useEffect(() => {
    if (!userId) return;
    const socket: Socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      dispatch({ type: 'socket/connected' });
      // Re-sync after a reconnect: this restores a matched or queued state honestly.
      const current = stateRef.current;
      if (current.phase === 'queued' || current.phase === 'matched') {
        socket.emit(
          MATCHMAKING_CLIENT_EVENTS.status,
          {},
          (response: MatchmakingAck | undefined) => {
            if (response && !response.ok) return;
          },
        );
      }
    });
    socket.on('disconnect', () => {
      dispatch({ type: 'socket/disconnected' });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.queued, (payload: MatchmakingStatusPayload) => {
      dispatch({ type: 'status/received', status: payload });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.status, (payload: MatchmakingStatusPayload) => {
      dispatch({ type: 'status/received', status: payload });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.matched, (payload: MatchmakingMatchedPayload) => {
      dispatch({ type: 'matched', payload });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.noMatch, () => {
      dispatch({ type: 'no_match' });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.timeout, () => {
      dispatch({ type: 'timeout' });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.left, () => {
      dispatch({ type: 'left' });
    });
    socket.on(MATCHMAKING_SERVER_EVENTS.ended, (payload: { outcome?: string }) => {
      dispatch({ type: 'ended', outcome: payload?.outcome });
    });
    socket.on(CALL_SERVER_EVENTS.ended, (payload: { callId?: string }) => {
      const matched = stateRef.current.matched;
      if (matched && payload?.callId === matched.callId && stateRef.current.phase === 'matched') {
        // If matchmaking:ended arrives after call.ended, the reducer treats both idempotently.
        dispatch({ type: 'ended', outcome: undefined });
      }
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [userId]);

  const value = useMemo<MatchContextValue>(
    () => ({
      state,
      join: async (filters) => {
        dispatch({ type: 'join/requested', filters });
        const ack = await emit(MATCHMAKING_CLIENT_EVENTS.join, { filters });
        if (!ack.ok) {
          dispatch({ type: 'error', message: ack.error.message });
          return;
        }
        if (ack.state?.state === 'queued') {
          dispatch({ type: 'status/received', status: ack.state });
        }
      },
      leave: async () => {
        const ack = await emit(MATCHMAKING_CLIENT_EVENTS.leave, {});
        if (ack.ok) dispatch({ type: 'left' });
        else dispatch({ type: 'error', message: ack.error.message });
      },
      widen: async () => {
        const ack = await emit(MATCHMAKING_CLIENT_EVENTS.widen, {});
        if (!ack.ok) {
          dispatch({ type: 'notice', message: ack.error.message });
          return;
        }
        if (ack.state?.state === 'queued') {
          dispatch({ type: 'status/received', status: ack.state });
        }
      },
      skip: async () => {
        const matched = stateRef.current.matched;
        if (!matched) return;
        const ack = await emit(MATCHMAKING_CLIENT_EVENTS.skip, { matchId: matched.matchId });
        if (!ack.ok) {
          dispatch({ type: 'notice', message: ack.error.message });
          return;
        }
        if (ack.state) dispatch({ type: 'status/received', status: ack.state });
      },
      reset: () => dispatch({ type: 'reset' }),
      setNotice: (message) => dispatch({ type: 'notice', message }),
    }),
    [state, emit],
  );

  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}
