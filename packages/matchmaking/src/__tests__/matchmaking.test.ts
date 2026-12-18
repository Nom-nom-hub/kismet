import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATCH_PREFERENCES,
  matchmakingQueueKey,
  passesRegionRule,
  scoreCompatibility,
} from '../index.js';

describe('scoreCompatibility', () => {
  const mira = {
    languages: ['en', 'es'],
    interestIds: ['music', 'hiking', 'film'],
    countryCode: 'PT',
  };
  const noah = {
    languages: ['en', 'fr'],
    interestIds: ['music', 'film', 'chess'],
    countryCode: 'PT',
  };
  const kai = { languages: ['ja'], interestIds: ['chess'], countryCode: 'JP' };

  it('is symmetric', () => {
    expect(scoreCompatibility(mira, noah).score).toBe(scoreCompatibility(noah, mira).score);
    expect(scoreCompatibility(mira, kai).score).toBe(scoreCompatibility(kai, mira).score);
  });

  it('scores shared signals and explains them', () => {
    const result = scoreCompatibility(mira, noah);
    expect(result.sharedLanguages).toEqual(['en']);
    expect(result.sharedInterests.sort()).toEqual(['film', 'music']);
    expect(result.reasons).toEqual(['shared_language', 'shared_interests', 'same_country']);
    // language 1/2 * .4 + interests 2/4 * .4 + region 1 * .2 = 0.6
    expect(result.score).toBe(0.6);
  });

  it('scores unrelated profiles low but never negative', () => {
    const result = scoreCompatibility(mira, kai);
    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
  });

  it('ignores a signal when the user turned it off', () => {
    const result = scoreCompatibility(mira, noah, {
      ...DEFAULT_MATCH_PREFERENCES,
      allowInterestMatching: false,
    });
    expect(result.sharedInterests).toEqual([]);
    expect(result.score).toBe(0.4);
  });

  it('is case-insensitive and tolerates duplicates', () => {
    const result = scoreCompatibility(
      { languages: ['EN', 'en'], interestIds: ['Music'] },
      { languages: ['en'], interestIds: ['music', 'MUSIC'] },
    );
    expect(result.sharedLanguages).toEqual(['en']);
    expect(result.sharedInterests).toEqual(['music']);
  });
});

describe('region rule', () => {
  const prefs = { regionPreference: 'same_country' as const };
  it('filters only when both users declared a different country', () => {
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
