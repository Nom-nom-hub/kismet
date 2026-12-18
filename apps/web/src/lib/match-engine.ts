import type {
  MatchmakingFiltersPayload,
  MatchmakingMatchedPayload,
  MatchmakingStatusPayload,
} from '@kismet/realtime';

export type MatchPhase = 'idle' | 'queued' | 'matched' | 'timeout' | 'error';

export interface MatchState {
  phase: MatchPhase;
  /** Last submitted filters; kept across timeout/error so retry is one click. */
  filters: MatchmakingFiltersPayload;
  position: number | null;
  estimatedWaitSeconds: number | null;
  waitingSince: string | null;
  widenAvailable: boolean;
  widened: boolean;
  noMatch: boolean;
  matched: MatchmakingMatchedPayload | null;
  notice: string | null;
  error: string | null;
  connected: boolean;
  reconnecting: boolean;
}

export const DEFAULT_FILTERS: MatchmakingFiltersPayload = {
  sharedInterests: false,
  language: null,
  topic: null,
  region: 'any',
  widenIfWaiting: true,
};

export const initialMatchState: MatchState = {
  phase: 'idle',
  filters: DEFAULT_FILTERS,
  position: null,
  estimatedWaitSeconds: null,
  waitingSince: null,
  widenAvailable: false,
  widened: false,
  noMatch: false,
  matched: null,
  notice: null,
  error: null,
  connected: false,
  reconnecting: false,
};

export type MatchAction =
  | { type: 'filters/set'; filters: MatchmakingFiltersPayload }
  | { type: 'socket/connected' }
  | { type: 'socket/disconnected' }
  | { type: 'join/requested'; filters: MatchmakingFiltersPayload }
  | { type: 'status/received'; status: MatchmakingStatusPayload }
  | { type: 'matched'; payload: MatchmakingMatchedPayload }
  | { type: 'no_match' }
  | { type: 'timeout' }
  | { type: 'left' }
  | { type: 'ended'; outcome?: string }
  | { type: 'error'; message: string }
  | { type: 'notice'; message: string | null }
  | { type: 'reset' };

const END_NOTICES: Record<string, string> = {
  completed: 'The call ended.',
  skipped: 'The match was skipped.',
  expired: 'The match timed out and ended.',
  peer_left: 'The other person left the match.',
};

function applyStatus(state: MatchState, status: MatchmakingStatusPayload): MatchState {
  if (status.state === 'queued') {
    return {
      ...state,
      phase: 'queued',
      matched: null,
      error: null,
      filters: status.filters ?? state.filters,
      position: status.position ?? 1,
      estimatedWaitSeconds: status.estimatedWaitSeconds ?? null,
      waitingSince: status.waitingSince ?? state.waitingSince,
      widenAvailable: status.widenAvailable ?? false,
      widened: status.widened ?? false,
      noMatch: status.noMatch ?? false,
    };
  }
  if (status.state === 'matched') {
    return {
      ...state,
      phase: 'matched',
      position: null,
      estimatedWaitSeconds: null,
      noMatch: false,
      error: null,
    };
  }
  return {
    ...state,
    phase: 'idle',
    matched: null,
    position: null,
    estimatedWaitSeconds: null,
    waitingSince: null,
    widenAvailable: false,
    widened: false,
    noMatch: false,
    error: null,
  };
}

/** Pure state transitions for the matchmaking UI. */
export function matchReducer(state: MatchState, action: MatchAction): MatchState {
  switch (action.type) {
    case 'filters/set':
      return { ...state, filters: action.filters };
    case 'socket/connected':
      return { ...state, connected: true, reconnecting: false };
    case 'socket/disconnected':
      return {
        ...state,
        connected: false,
        reconnecting: state.phase === 'queued' || state.phase === 'matched',
        notice:
          state.phase === 'queued' || state.phase === 'matched'
            ? 'Connection lost. Reconnecting…'
            : state.notice,
      };
    case 'join/requested':
      return {
        ...initialMatchState,
        connected: state.connected,
        filters: action.filters,
        phase: 'queued',
        position: 1,
        notice: null,
      };
    case 'status/received':
      return applyStatus(state, action.status);
    case 'matched':
      return {
        ...state,
        phase: 'matched',
        filters: action.payload.filters,
        matched: action.payload,
        position: null,
        estimatedWaitSeconds: null,
        noMatch: false,
        widenAvailable: false,
        error: null,
        notice: null,
      };
    case 'no_match':
      return { ...state, phase: 'queued', noMatch: true, notice: null };
    case 'timeout':
      return {
        ...state,
        phase: 'timeout',
        matched: null,
        position: null,
        estimatedWaitSeconds: null,
        waitingSince: null,
        noMatch: false,
        notice: null,
      };
    case 'left':
      return { ...applyStatus(state, { state: 'idle' }), notice: null };
    case 'ended':
      return {
        ...state,
        phase: 'idle',
        matched: null,
        position: null,
        estimatedWaitSeconds: null,
        noMatch: false,
        widenAvailable: false,
        notice: END_NOTICES[action.outcome ?? ''] ?? 'The match ended.',
      };
    case 'error':
      return { ...state, phase: 'error', error: action.message, notice: null };
    case 'notice':
      return { ...state, notice: action.message };
    case 'reset':
      return { ...initialMatchState, connected: state.connected, filters: state.filters };
    default:
      return state;
  }
}

/** Client-side filter summary; kept pure so the UI and tests agree. */
export function hasRestrictiveFilters(filters: MatchmakingFiltersPayload): boolean {
  return (
    filters.sharedInterests ||
    filters.language !== null ||
    filters.topic !== null ||
    filters.region !== 'any'
  );
}

export function formatWait(seconds: number | null): string {
  if (seconds === null || seconds < 0) return 'Calculating…';
  if (seconds < 60) return `About ${Math.max(5, Math.round(seconds))} seconds`;
  const minutes = Math.round(seconds / 60);
  return `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
