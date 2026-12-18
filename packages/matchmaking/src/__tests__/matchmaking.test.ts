import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATCH_FILTERS,
  DEFAULT_MATCH_PREFERENCES,
  MATCH_WEIGHTS,
  areFiltersCompatible,
  avoidancePenalty,
  avoidanceTier,
  callEndToMatchOutcome,
  effectiveFilters,
  estimateQueuePosition,
  hasRestrictiveFilters,
  matchKindFromFilters,
  matchmakingQueueKey,
  passesRegionRule,
  relaxFilters,
  scoreCompatibility,
  selectFifoMatch,
  timezoneCloseness,
  type MatchFilters,
  type QueueCandidate,
} from '../index.js';

const NOW = new Date('2026-12-18T12:00:00Z');

describe('scoreCompatibility', () => {
  const mira = {
    languages: ['en', 'es'],
    interestIds: ['music', 'hiking', 'film'],
    countryCode: 'PT',
    timezone: 'Europe/Lisbon',
    topic: 'film',
  };
  const noah = {
    languages: ['en', 'fr'],
    interestIds: ['music', 'film', 'chess'],
    countryCode: 'PT',
    timezone: 'Europe/Lisbon',
    topic: 'film',
  };
  const kai = {
    languages: ['ja'],
    interestIds: ['chess'],
    countryCode: 'JP',
    timezone: 'Asia/Tokyo',
  };

  it('weights cover interests, language, topic and region and sum to one', () => {
    const sum =
      MATCH_WEIGHTS.interests + MATCH_WEIGHTS.language + MATCH_WEIGHTS.topic + MATCH_WEIGHTS.region;
    expect(sum).toBeCloseTo(1, 5);
  });

  it('is symmetric', () => {
    expect(scoreCompatibility(mira, noah, DEFAULT_MATCH_PREFERENCES, NOW).score).toBe(
      scoreCompatibility(noah, mira, DEFAULT_MATCH_PREFERENCES, NOW).score,
    );
    expect(scoreCompatibility(mira, kai, DEFAULT_MATCH_PREFERENCES, NOW).score).toBe(
      scoreCompatibility(kai, mira, DEFAULT_MATCH_PREFERENCES, NOW).score,
    );
  });

  it('scores shared signals and explains them', () => {
    const result = scoreCompatibility(mira, noah, DEFAULT_MATCH_PREFERENCES, NOW);
    expect(result.sharedLanguages).toEqual(['en']);
    expect(result.sharedInterests.sort()).toEqual(['film', 'music']);
    expect(result.sharedTopic).toBe('film');
    expect(result.reasons).toEqual([
      'shared_language',
      'shared_interests',
      'shared_topic',
      'same_country',
      'close_timezone',
    ]);
    // language .5*.25 + interests .5*.35 + topic 1*.2 + region 1*.2 = 0.7
    expect(result.score).toBe(0.7);
  });

  it('scores unrelated profiles very low but never negative', () => {
    const result = scoreCompatibility(mira, kai, DEFAULT_MATCH_PREFERENCES, NOW);
    expect(result.score).toBeGreaterThan(0);
    expect(result.score).toBeLessThan(0.1);
    expect(result.sharedLanguages).toEqual([]);
    expect(result.sharedInterests).toEqual([]);
    expect(result.reasons).not.toContain('shared_interests');
  });

  it('ignores a signal when the user turned it off', () => {
    const result = scoreCompatibility(
      mira,
      noah,
      { ...DEFAULT_MATCH_PREFERENCES, allowInterestMatching: false },
      NOW,
    );
    expect(result.sharedInterests).toEqual([]);
    expect(result.score).toBeCloseTo(0.7 - 0.5 * MATCH_WEIGHTS.interests, 6);
  });

  it('is case-insensitive and tolerates duplicates', () => {
    const result = scoreCompatibility(
      { languages: ['EN', 'en'], interestIds: ['Music'], topic: 'Music' },
      { languages: ['en'], interestIds: ['music', 'MUSIC'], topic: 'music' },
      DEFAULT_MATCH_PREFERENCES,
      NOW,
    );
    expect(result.sharedLanguages).toEqual(['en']);
    expect(result.sharedInterests).toEqual(['music']);
    expect(result.sharedTopic).toBe('music');
  });
});

describe('timezone closeness', () => {
  it('is 1 for the same offset, lower for far offsets and neutral when unknown', () => {
    expect(timezoneCloseness('Europe/Lisbon', 'Europe/Lisbon', NOW)).toBe(1);
    expect(timezoneCloseness('Europe/Lisbon', 'Atlantic/Reykjavik', NOW)).toBe(1);
    expect(timezoneCloseness('Europe/Lisbon', 'Europe/Madrid', NOW)).toBeCloseTo(11 / 12, 3);
    expect(timezoneCloseness('Europe/Lisbon', 'Asia/Tokyo', NOW)).toBeCloseTo(0.25, 3);
    expect(timezoneCloseness(null, 'Asia/Tokyo', NOW)).toBe(0.5);
    expect(timezoneCloseness('Not/AZone', 'Asia/Tokyo', NOW)).toBe(0.5);
  });
});

describe('region rule', () => {
  it('filters same_country only when both users declared a different country', () => {
    const prefs = { regionPreference: 'same_country' as const };
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], countryCode: 'PT' },
        { languages: [], interestIds: [], countryCode: 'jp' },
        prefs,
      ),
    ).toBe(false);
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], countryCode: 'PT' },
        { languages: [], interestIds: [], countryCode: 'pt' },
        prefs,
      ),
    ).toBe(true);
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], countryCode: null },
        { languages: [], interestIds: [], countryCode: 'jp' },
        prefs,
      ),
    ).toBe(true);
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], countryCode: 'PT' },
        { languages: [], interestIds: [], countryCode: 'jp' },
        { regionPreference: 'any' },
      ),
    ).toBe(true);
  });

  it('filters same_timezone by UTC offset within one hour', () => {
    const prefs = { regionPreference: 'same_timezone' as const };
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], timezone: 'Europe/Lisbon' },
        { languages: [], interestIds: [], timezone: 'Europe/Madrid' },
        prefs,
        NOW,
      ),
    ).toBe(true);
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], timezone: 'Europe/Lisbon' },
        { languages: [], interestIds: [], timezone: 'Asia/Tokyo' },
        prefs,
        NOW,
      ),
    ).toBe(false);
    expect(
      passesRegionRule(
        { languages: [], interestIds: [], timezone: null },
        { languages: [], interestIds: [], timezone: 'Asia/Tokyo' },
        prefs,
        NOW,
      ),
    ).toBe(true);
  });
});

describe('filters', () => {
  const a = {
    languages: ['en', 'es'],
    interestIds: ['music', 'film'],
    countryCode: 'PT',
    timezone: 'Europe/Lisbon',
  };
  const b = {
    languages: ['en'],
    interestIds: ['film', 'chess'],
    countryCode: 'PT',
    timezone: 'Europe/Lisbon',
  };
  const c = {
    languages: ['ja'],
    interestIds: ['chess'],
    countryCode: 'JP',
    timezone: 'Asia/Tokyo',
  };

  it('empty filters match anyone eligible', () => {
    expect(areFiltersCompatible(a, DEFAULT_MATCH_FILTERS, c, DEFAULT_MATCH_FILTERS, NOW)).toBe(
      true,
    );
  });

  it('shared interests, language and topic require both members to qualify', () => {
    const filters: MatchFilters = {
      ...DEFAULT_MATCH_FILTERS,
      sharedInterests: true,
      language: 'en',
      topic: 'film',
    };
    expect(areFiltersCompatible(a, filters, b, DEFAULT_MATCH_FILTERS, NOW)).toBe(true);
    expect(areFiltersCompatible(a, filters, c, DEFAULT_MATCH_FILTERS, NOW)).toBe(false);
    // A candidate's filter also applies: b only speaks en, c only speaks ja.
    expect(
      areFiltersCompatible(a, DEFAULT_MATCH_FILTERS, c, { ...filters, language: 'ja' }, NOW),
    ).toBe(false);
  });

  it('region filter is mutual', () => {
    const ptOnly: MatchFilters = { ...DEFAULT_MATCH_FILTERS, region: 'same_country' };
    expect(areFiltersCompatible(a, DEFAULT_MATCH_FILTERS, b, ptOnly, NOW)).toBe(true);
    expect(areFiltersCompatible(a, DEFAULT_MATCH_FILTERS, c, ptOnly, NOW)).toBe(false);
  });

  it('relaxes filters only when widenIfWaiting is on and the wait passed', () => {
    const restrictive: MatchFilters = {
      ...DEFAULT_MATCH_FILTERS,
      sharedInterests: true,
      language: 'ja',
      topic: 'books',
      region: 'same_country',
      widenIfWaiting: true,
    };
    expect(hasRestrictiveFilters(restrictive)).toBe(true);
    expect(effectiveFilters(restrictive, 10_000, 20_000).widened).toBe(false);
    const widened = effectiveFilters(restrictive, 20_000, 20_000);
    expect(widened.widened).toBe(true);
    expect(widened.filters).toEqual({ ...relaxFilters(restrictive), widenIfWaiting: true });
    expect(hasRestrictiveFilters(widened.filters)).toBe(false);
    const noWiden = { ...restrictive, widenIfWaiting: false };
    expect(effectiveFilters(noWiden, 60_000, 20_000).widened).toBe(false);
  });

  it('maps filters to a match kind', () => {
    expect(matchKindFromFilters(DEFAULT_MATCH_FILTERS)).toBe('random');
    expect(matchKindFromFilters({ ...DEFAULT_MATCH_FILTERS, region: 'same_country' })).toBe(
      'region',
    );
    expect(matchKindFromFilters({ ...DEFAULT_MATCH_FILTERS, language: 'en' })).toBe('language');
    expect(matchKindFromFilters({ ...DEFAULT_MATCH_FILTERS, sharedInterests: true })).toBe(
      'interest',
    );
    expect(
      matchKindFromFilters({ ...DEFAULT_MATCH_FILTERS, topic: 'film', sharedInterests: true }),
    ).toBe('topic');
  });
});

describe('recently-met avoidance', () => {
  const options = { avoidWindowMs: 60_000, escalationWindowMs: 600_000 };
  it('blocks pairs inside the avoid window', () => {
    expect(
      avoidanceTier([{ metAt: new Date(NOW.getTime() - 30_000), count: 1 }], NOW, options),
    ).toBe('blocked');
    expect(
      avoidancePenalty([{ metAt: new Date(NOW.getTime() - 30_000), count: 1 }], NOW, options),
    ).toBe(1);
  });

  it('discourages pairs inside the escalation window with an escalating penalty', () => {
    const once = [{ metAt: new Date(NOW.getTime() - 120_000), count: 1 }];
    const twice = [{ metAt: new Date(NOW.getTime() - 120_000), count: 2 }];
    const many = [{ metAt: new Date(NOW.getTime() - 120_000), count: 9 }];
    expect(avoidanceTier(once, NOW, options)).toBe('discouraged');
    expect(avoidancePenalty(once, NOW, options)).toBe(0.1);
    expect(avoidancePenalty(twice, NOW, options)).toBe(0.2);
    expect(avoidancePenalty(many, NOW, options)).toBe(0.3);
    expect(
      avoidanceTier([{ metAt: new Date(NOW.getTime() - 700_000), count: 1 }], NOW, options),
    ).toBe('clear');
  });
});

describe('FIFO fairness', () => {
  const user = (slug: string, interests: string[]) => ({ slug, interests });
  const filters: MatchFilters = { ...DEFAULT_MATCH_FILTERS, widenIfWaiting: false };
  const candidate = (
    slug: string,
    joinedAtMs: number,
    joinedSeq: number,
    interests: string[] = ['film'],
  ): QueueCandidate<{ slug: string; interests: string[] }> => ({
    profile: user(slug, interests),
    filters,
    joinedAt: new Date(joinedAtMs),
    joinedSeq,
  });
  const compatible = (
    a: { interests: string[] },
    _filtersA: MatchFilters,
    b: { interests: string[] },
  ): boolean => a.interests.some((interest) => b.interests.includes(interest));

  it('picks the longest-waiting compatible candidate, not the newest', () => {
    const candidates = [
      candidate('newest', NOW.getTime() - 1_000, 3),
      candidate('oldest', NOW.getTime() - 30_000, 1),
      candidate('middle', NOW.getTime() - 10_000, 2),
    ];
    const result = selectFifoMatch(
      { profile: user('me', ['film']), filters },
      candidates,
      () => [],
      NOW,
      { widenAfterMs: 60_000, isCompatible: compatible },
    );
    expect(result?.candidate.profile.slug).toBe('oldest');
  });

  it('skips incompatible older candidates', () => {
    const candidates = [
      candidate('old-incompatible', NOW.getTime() - 30_000, 1, ['chess']),
      candidate('newer-compatible', NOW.getTime() - 5_000, 2, ['film']),
    ];
    const result = selectFifoMatch(
      { profile: user('me', ['film']), filters },
      candidates,
      () => [],
      NOW,
      { widenAfterMs: 60_000, isCompatible: compatible },
    );
    expect(result?.candidate.profile.slug).toBe('newer-compatible');
  });

  it('skips blocked pairs and prefers clear candidates over recently-met ones', () => {
    const candidates = [
      candidate('blocked', NOW.getTime() - 30_000, 1),
      candidate('recent', NOW.getTime() - 20_000, 2),
      candidate('fresh', NOW.getTime() - 5_000, 3),
    ];
    const result = selectFifoMatch(
      { profile: user('me', ['film']), filters },
      candidates,
      (profile) => {
        if (profile.slug === 'blocked') {
          return [{ metAt: new Date(NOW.getTime() - 10_000), count: 1 }];
        }
        if (profile.slug === 'recent') {
          return [{ metAt: new Date(NOW.getTime() - 5 * 60_000), count: 1 }];
        }
        return [];
      },
      NOW,
      {
        widenAfterMs: 60_000,
        avoidance: { avoidWindowMs: 60_000, escalationWindowMs: 3_600_000 },
        isCompatible: compatible,
      },
    );
    expect(result?.candidate.profile.slug).toBe('fresh');
    // When only recently-met candidates remain, the longest-waiting one is used.
    const onlyRecent = selectFifoMatch(
      { profile: user('me', ['film']), filters },
      candidates.slice(0, 2).filter((item) => item.profile.slug !== 'blocked'),
      () => [{ metAt: new Date(NOW.getTime() - 5 * 60_000), count: 1 }],
      NOW,
      {
        widenAfterMs: 60_000,
        avoidance: { avoidWindowMs: 60_000, escalationWindowMs: 3_600_000 },
        isCompatible: compatible,
      },
    );
    expect(onlyRecent?.candidate.profile.slug).toBe('recent');
  });

  it('uses widened filters for long-waiting candidates and reports it', () => {
    const restrictive: MatchFilters = {
      ...DEFAULT_MATCH_FILTERS,
      language: 'ja',
      widenIfWaiting: true,
    };
    const longWaiter: QueueCandidate<{ slug: string; interests: string[] }> = {
      profile: user('long', ['film']),
      filters: restrictive,
      joinedAt: new Date(NOW.getTime() - 60_000),
      joinedSeq: 1,
    };
    const result = selectFifoMatch(
      {
        profile: user('me', ['film']),
        filters: { ...DEFAULT_MATCH_FILTERS, widenIfWaiting: false },
      },
      [longWaiter],
      () => [],
      NOW,
      {
        widenAfterMs: 30_000,
        avoidance: { avoidWindowMs: 0, escalationWindowMs: 0 },
        isCompatible: compatible,
      },
    );
    expect(result?.widened).toBe(true);
  });
});

describe('queue estimate and outcomes', () => {
  it('estimates position and wait from the average match time', () => {
    expect(estimateQueuePosition(0, 15)).toEqual({ position: 1, estimatedWaitSeconds: 8 });
    expect(estimateQueuePosition(3, 10)).toEqual({ position: 4, estimatedWaitSeconds: 35 });
  });

  it('maps call end reasons to match outcomes', () => {
    expect(callEndToMatchOutcome('hangup', true)).toBe('completed');
    expect(callEndToMatchOutcome('hangup', false)).toBe('skipped');
    expect(callEndToMatchOutcome('rejected', false)).toBe('skipped');
    expect(callEndToMatchOutcome('no_answer', false)).toBe('skipped');
    expect(callEndToMatchOutcome('skipped', true)).toBe('skipped');
    expect(callEndToMatchOutcome('expired', true)).toBe('expired');
    expect(callEndToMatchOutcome('peer_left', true)).toBe('peer_left');
    expect(callEndToMatchOutcome('session_expired', true)).toBe('peer_left');
  });
});

describe('matchmakingQueueKey', () => {
  it('builds namespaced keys', () => {
    expect(matchmakingQueueKey('random', 'global')).toBe('kismet:mm:queue:random:global');
    expect(matchmakingQueueKey('interest', 'music_lovers')).toBe(
      'kismet:mm:queue:interest:music_lovers',
    );
  });

  it('rejects missing or unsafe segments', () => {
    expect(() => matchmakingQueueKey()).toThrow(/at least one/);
    expect(() => matchmakingQueueKey('random', 'a:b')).toThrow(/Invalid/);
    expect(() => matchmakingQueueKey('Random Pool')).toThrow(/Invalid/);
    expect(() => matchmakingQueueKey('x'.repeat(65))).toThrow(/Invalid/);
  });
});
