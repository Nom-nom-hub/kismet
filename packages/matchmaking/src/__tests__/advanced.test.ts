import { describe, expect, it } from 'vitest';
import {
  ADVANCED_FIFO_WINDOW,
  ADVANCED_MATCH_WEIGHTS,
  DEFAULT_MATCH_FILTERS,
  REPUTATION_SCORE_CAP,
  reputationScore,
  scoreAdvancedCompatibility,
  selectFifoMatch,
  sharedInterestScore,
  type QueueCandidate,
} from '../index.js';

const NOW = new Date('2026-12-18T12:00:00Z');

function candidate(id: string, minutesAgo: number, seq: number): QueueCandidate<{ id: string }> {
  return {
    profile: { id },
    filters: DEFAULT_MATCH_FILTERS,
    joinedAt: new Date(NOW.getTime() - minutesAgo * 60_000),
    joinedSeq: seq,
  };
}

describe('advanced matching weights (Phase 9)', () => {
  it('weights sum to one and the FIFO window is bounded', () => {
    const sum =
      ADVANCED_MATCH_WEIGHTS.compatibility +
      ADVANCED_MATCH_WEIGHTS.reputation +
      ADVANCED_MATCH_WEIGHTS.sharedInterests;
    expect(sum).toBeCloseTo(1, 5);
    expect(ADVANCED_FIFO_WINDOW).toBeGreaterThan(1);
    expect(ADVANCED_FIFO_WINDOW).toBeLessThanOrEqual(20);
  });

  it('normalises reputation to 0..1 with no negative values', () => {
    expect(reputationScore(-50)).toBe(0);
    expect(reputationScore(0)).toBe(0);
    expect(reputationScore(REPUTATION_SCORE_CAP / 2)).toBe(0.5);
    expect(reputationScore(REPUTATION_SCORE_CAP)).toBe(1);
    expect(reputationScore(REPUTATION_SCORE_CAP * 5)).toBe(1);
  });

  it('scores shared interests with Jaccard overlap', () => {
    expect(sharedInterestScore(['film', 'music'], ['film', 'music'])).toBe(1);
    expect(sharedInterestScore(['film'], ['film', 'music', 'gaming'])).toBe(0.333);
    expect(sharedInterestScore([], ['film'])).toBe(0);
    expect(sharedInterestScore([], [])).toBe(0);
  });

  it('layers base compatibility, reputation and shared interests with the documented weights', () => {
    const score = scoreAdvancedCompatibility({
      compatibility: 0.5,
      reputation: 0.5,
      sharedInterests: 0.5,
    });
    expect(score).toBe(0.5);
    // Higher reputation and shared interests increase the score; nothing is negative.
    expect(
      scoreAdvancedCompatibility({ compatibility: 0.5, reputation: 1, sharedInterests: 1 }),
    ).toBeGreaterThan(score);
    expect(
      scoreAdvancedCompatibility({ compatibility: 0, reputation: 0, sharedInterests: 0 }),
    ).toBe(0);
    expect(
      scoreAdvancedCompatibility({ compatibility: 1, reputation: 1, sharedInterests: 1 }),
    ).toBe(1);
  });

  it('reorders only the oldest FIFO window and keeps the FIFO order for ties', () => {
    const candidates = [
      candidate('first', 10, 1),
      candidate('second', 9, 2),
      candidate('third', 8, 3),
      candidate('fourth', 7, 4),
    ];
    const scores: Record<string, number> = {
      first: 0.2,
      second: 0.9,
      third: 0.4,
      fourth: 1,
    };
    // Window of 3: "fourth" has the highest score but is outside the oldest 3.
    const result = selectFifoMatch(
      { profile: { id: 'me' }, filters: DEFAULT_MATCH_FILTERS },
      candidates,
      () => [],
      NOW,
      { widenAfterMs: 60_000, rank: (profile) => scores[profile.id] ?? null, rankWindow: 3 },
    );
    expect(result?.candidate.profile.id).toBe('second');

    // Equal scores fall back to the longest-waiting member (FIFO).
    const tied = selectFifoMatch(
      { profile: { id: 'me' }, filters: DEFAULT_MATCH_FILTERS },
      candidates,
      () => [],
      NOW,
      { widenAfterMs: 60_000, rank: () => 0.5, rankWindow: 3 },
    );
    expect(tied?.candidate.profile.id).toBe('first');
  });

  it('ignores candidates that are not opted in and never bypasses avoidance', () => {
    const candidates = [candidate('old', 10, 1), candidate('new', 5, 2)];
    const result = selectFifoMatch(
      { profile: { id: 'me' }, filters: DEFAULT_MATCH_FILTERS },
      candidates,
      (profile) =>
        profile.id === 'new' ? [{ metAt: new Date(NOW.getTime() - 60_000), count: 1 }] : [],
      NOW,
      {
        widenAfterMs: 60_000,
        rank: (profile) => (profile.id === 'new' ? 1 : null),
        rankWindow: 10,
      },
    );
    expect(result?.candidate.profile.id).toBe('old');
  });
});
