/**
 * In-process hooks fired when sessions stop being valid (logout, revoke, password change
 * or reset). The realtime gateway listens so it can close sockets and end active calls
 * instead of keeping a call alive for a session that no longer exists.
 */
export type SessionsRevokedListener = (sessionIds: string[], reason: string) => void;

export interface SessionHooks {
  onSessionsRevoked(sessionIds: string[], reason: string): void;
  subscribe(listener: SessionsRevokedListener): () => void;
}

export function createSessionHooks(): SessionHooks {
  const listeners = new Set<SessionsRevokedListener>();
  return {
    onSessionsRevoked(sessionIds, reason) {
      if (sessionIds.length === 0) return;
      for (const listener of listeners) {
        try {
          listener(sessionIds, reason);
        } catch {
          // A listener must never break the auth request that triggered it.
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
