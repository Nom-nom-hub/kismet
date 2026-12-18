import { createContext, useContext } from 'react';
import type { MatchmakingFiltersPayload } from '@kismet/realtime';
import type { MatchState } from './match-engine';

export interface MatchContextValue {
  state: MatchState;
  join(filters: MatchmakingFiltersPayload): Promise<void>;
  leave(): Promise<void>;
  widen(): Promise<void>;
  skip(): Promise<void>;
  reset(): void;
  setNotice(message: string | null): void;
}

export const MatchContext = createContext<MatchContextValue | null>(null);

export function useMatch(): MatchContextValue {
  const context = useContext(MatchContext);
  if (!context) throw new Error('useMatch must be used inside MatchProvider');
  return context;
}
