import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import type { MessageAck } from '@kismet/realtime';
import { useAuth } from './auth';

type SocialEventHandler = (event: string, payload: unknown) => void;

interface SocialRealtimeState {
  subscribe: (handler: SocialEventHandler) => () => void;
  emitAck: (event: string, payload: unknown) => Promise<MessageAck>;
  connected: boolean;
}

const SocialRealtimeContext = createContext<SocialRealtimeState | null>(null);

/**
 * One authenticated Socket.IO connection shared by the social screens. Components
 * subscribe to raw server events and send message/typing/read events with an ack.
 */
export function SocialRealtimeProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const userId = me?.user.id ?? null;
  const socketRef = useRef<Socket | null>(null);
  const handlersRef = useRef(new Set<SocialEventHandler>());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const socket: Socket = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;
    socket.on('connect', () => {
      setConnected(true);
    });
    socket.on('disconnect', () => {
      setConnected(false);
    });
    socket.onAny((event: string, payload: unknown) => {
      for (const handler of handlersRef.current) handler(event, payload);
    });
    return () => {
      socketRef.current = null;
      setConnected(false);
      socket.close();
    };
  }, [userId]);

  const subscribe = useCallback((handler: SocialEventHandler) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  const emitAck = useCallback((event: string, payload: unknown): Promise<MessageAck> => {
    return new Promise((resolve) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        resolve({
          ok: false,
          error: {
            code: 'UNAVAILABLE',
            message: 'Not connected. Check your connection and try again.',
          },
        });
        return;
      }
      socket
        .timeout(8000)
        .emit(event, payload, (error: Error | null, response: MessageAck | undefined) => {
          if (error) {
            resolve({
              ok: false,
              error: { code: 'TIMEOUT', message: 'The server did not answer. Try again.' },
            });
          } else if (!response) {
            resolve({
              ok: false,
              error: { code: 'INVALID_RESPONSE', message: 'Unexpected response from the server.' },
            });
          } else {
            resolve(response);
          }
        });
    });
  }, []);

  const value = useMemo<SocialRealtimeState>(
    () => ({ subscribe, emitAck, connected }),
    [subscribe, emitAck, connected],
  );

  return <SocialRealtimeContext.Provider value={value}>{children}</SocialRealtimeContext.Provider>;
}

export function useSocialEvents(handler: SocialEventHandler): void {
  const context = useContext(SocialRealtimeContext);
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);
  useEffect(() => {
    if (!context) return;
    return context.subscribe((event, payload) => handlerRef.current(event, payload));
  }, [context]);
}

export function useSocialRealtime(): SocialRealtimeState {
  const context = useContext(SocialRealtimeContext);
  if (!context) throw new Error('useSocialRealtime must be used inside SocialRealtimeProvider');
  return context;
}
