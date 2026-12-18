import { describe, expect, it } from 'vitest';
import type { MatchmakingMatchedPayload } from '@kismet/realtime';
import {
  DEFAULT_FILTERS,
  formatWait,
  hasRestrictiveFilters,
  initialMatchState,
  matchReducer,
} from '../lib/match-engine';

const matched: MatchmakingMatchedPayload = {
  matchId: '11111111-1111-4111-8111-111111111111',
  callId: '22222222-2222-4222-8222-222222222222',
  role: 'callee',
  mode: 'random',
  peer: {
    id: '33333333-3333-4333-8333-333333333333',
    username: 'mira',
    displayName: 'Mira Lane',
    avatarUrl: null,
  },
  sharedInterests: ['Film'],
  commonLanguage: 'en',
  filters: { ...DEFAULT_FILTERS },
  expiresAt: '2026-12-18T13:00:00.000Z',
};

describe('matchReducer', () => {
  it('tracks connection state and queued position', () => {
    let state = matchReducer(initialMatchState, { type: 'socket/connected' });
    expect(state.connected).toBe(true);
    state = matchReducer(state, {
      type: 'join/requested',
      filters: { ...DEFAULT_FILTERS, language: 'en' },
    });
    expect(state.phase).toBe('queued');
    expect(state.filters.language).toBe('en');
    state = matchReducer(state, {
      type: 'status/received',
      status: {
        state: 'queued',
        position: 3,
        estimatedWaitSeconds: 38,
        waitingSince: '2026-12-18T12:00:00.000Z',
        filters: { ...DEFAULT_FILTERS, language: 'en' },
        widenAvailable: true,
        widened: false,
        noMatch: false,
      },
    });
    expect(state.position).toBe(3);
    expect(state.estimatedWaitSeconds).toBe(38);
    expect(state.widenAvailable).toBe(true);
  });

  it('shows the honest no-match state without leaving the queue', () => {
    let state = matchReducer(initialMatchState, {
      type: 'join/requested',
      filters: DEFAULT_FILTERS,
    });
    state = matchReducer(state, { type: 'no_match' });
    expect(state.phase).toBe('queued');
    expect(state.noMatch).toBe(true);
  });

  it('moves to matched, then idle with an outcome notice when the match ends', () => {
    let state = matchReducer(initialMatchState, {
      type: 'join/requested',
      filters: DEFAULT_FILTERS,
    });
    state = matchReducer(state, { type: 'matched', payload: matched });
    expect(state.phase).toBe('matched');
    expect(state.matched?.peer.displayName).toBe('Mira Lane');
    state = matchReducer(state, { type: 'ended', outcome: 'skipped' });
    expect(state.phase).toBe('idle');
    expect(state.matched).toBeNull();
    expect(state.notice).toBe('The match was skipped.');
  });

  it('handles timeout, error, reconnecting and exit from the queue', () => {
    let state = matchReducer(initialMatchState, {
      type: 'socket/disconnected',
    });
    expect(state.connected).toBe(false);
    state = matchReducer(state, { type: 'socket/connected' });
    state = matchReducer(state, { type: 'join/requested', filters: DEFAULT_FILTERS });
    state = matchReducer(state, { type: 'socket/disconnected' });
    expect(state.reconnecting).toBe(true);
    state = matchReducer(state, { type: 'socket/connected' });
    expect(state.reconnecting).toBe(false);
    state = matchReducer(state, { type: 'timeout' });
    expect(state.phase).toBe('timeout');
    state = matchReducer(state, { type: 'join/requested', filters: DEFAULT_FILTERS });
    state = matchReducer(state, { type: 'error', message: 'You are already in a match.' });
    expect(state.phase).toBe('error');
    expect(state.error).toBe('You are already in a match.');
    state = matchReducer(state, { type: 'join/requested', filters: DEFAULT_FILTERS });
    state = matchReducer(state, { type: 'left' });
    expect(state.phase).toBe('idle');
  });

  it('recognises restrictive filters and formats wait estimates', () => {
    expect(hasRestrictiveFilters(DEFAULT_FILTERS)).toBe(false);
    expect(hasRestrictiveFilters({ ...DEFAULT_FILTERS, language: 'en' })).toBe(true);
    expect(hasRestrictiveFilters({ ...DEFAULT_FILTERS, region: 'same_country' })).toBe(true);
    expect(formatWait(38)).toBe('About 38 seconds');
    expect(formatWait(5)).toBe('About 5 seconds');
    expect(formatWait(120)).toBe('About 2 minutes');
    expect(formatWait(null)).toBe('Calculating…');
  });
});
