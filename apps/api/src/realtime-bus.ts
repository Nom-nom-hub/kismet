import { roomChannel, userChannel } from '@kismet/realtime';

type Emitter = { to(room: string): { emit(event: string, payload: unknown): boolean } };

/**
 * Small bridge between REST services and the Socket.IO gateway. Services call
 * `emitToUser`; the gateway attaches the server once it exists. When no server is
 * attached (for example in a unit test), events are dropped silently.
 */
export interface RealtimeBus {
  attach(emitter: Emitter): void;
  emitToUser(userId: string, event: string, payload: unknown): void;
  emitToRoom(roomId: string, event: string, payload: unknown): void;
}

export function createRealtimeBus(): RealtimeBus {
  let emitter: Emitter | null = null;
  return {
    attach(next) {
      emitter = next;
    },
    emitToUser(userId, event, payload) {
      emitter?.to(userChannel(userId)).emit(event, payload);
    },
    emitToRoom(roomId, event, payload) {
      emitter?.to(roomChannel(roomId)).emit(event, payload);
    },
  };
}
