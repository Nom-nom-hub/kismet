/**
 * Matchmaking primitives (Phase 1 foundation).
 *
 * The queue engine (Redis atomic pairing, timeouts, recently-met avoidance,
 * skip/requeue) lands in Phase 4. This module owns the pure rules it will use:
 * compatibility scoring and namespaced queue keys. No private data belongs here.
 */
export type RegionPreference = 'any' | 'same_country';

export interface MatchPreferences {
  allowLanguageMatching: boolean;
  allowInterestMatching: boolean;
  regionPreference: RegionPreference;
}

export const DEFAULT_MATCH_PREFERENCES: MatchPreferences = {
  allowLanguageMatching: true,
  allowInterestMatching: true,
  regionPreference: 'any',
};

export interface PreferenceProfile {
  languages: readonly string[];
  interestIds: readonly string[];
  countryCode?: string | null;
}

export type CompatibilityReason = 'shared_language' | 'shared_interests' | 'same_country';

export interface CompatibilityResult {
  /** 0..1, rounded to three decimals. Higher means more shared signals. */
  score: number;
  sharedLanguages: string[];
  sharedInterests: string[];
  reasons: CompatibilityReason[];
}

const REGION_WEIGHT = 0.2;
const LANGUAGE_WEIGHT = 0.4;
const INTEREST_WEIGHT = 0.4;

function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))];
}

/** Region rule: 'same_country' hard-filters only when both users declared a country. */
export function passesRegionRule(
  a: PreferenceProfile,
  b: PreferenceProfile,
  preferences: Pick<MatchPreferences, 'regionPreference'>,
): boolean {
  if (preferences.regionPreference !== 'same_country') return true;
  if (!a.countryCode || !b.countryCode) return true;
  return a.countryCode.toUpperCase() === b.countryCode.toUpperCase();
}

/**
 * Deterministic, symmetric compatibility score used to rank candidate matches.
 * Symmetric means score(a, b) === score(b, a), which keeps queue fairness testable.
 */
export function scoreCompatibility(
  a: PreferenceProfile,
  b: PreferenceProfile,
  preferences: MatchPreferences = DEFAULT_MATCH_PREFERENCES,
): CompatibilityResult {
  const languagesA = normalizeTags(a.languages);
  const languagesB = normalizeTags(b.languages);
  const interestsA = normalizeTags(a.interestIds);
  const interestsB = normalizeTags(b.interestIds);

  const sharedLanguages = preferences.allowLanguageMatching
    ? languagesA.filter((language) => languagesB.includes(language))
    : [];
  const maxLanguages = Math.min(languagesA.length, languagesB.length);
  const languageScore = maxLanguages > 0 ? sharedLanguages.length / maxLanguages : 0;

  const sharedInterests = preferences.allowInterestMatching
    ? interestsA.filter((interest) => interestsB.includes(interest))
    : [];
  const unionSize = new Set([...interestsA, ...interestsB]).size;
  const interestScore = unionSize > 0 ? sharedInterests.length / unionSize : 0;

  const countryA = a.countryCode?.toUpperCase() || null;
  const countryB = b.countryCode?.toUpperCase() || null;
  const sameCountry = countryA !== null && countryA === countryB;
  const regionScore = sameCountry ? 1 : countryA && countryB ? 0 : 0.5;

  const raw =
    LANGUAGE_WEIGHT * languageScore + INTEREST_WEIGHT * interestScore + REGION_WEIGHT * regionScore;
  const reasons: CompatibilityReason[] = [];
  if (sharedLanguages.length > 0) reasons.push('shared_language');
  if (sharedInterests.length > 0) reasons.push('shared_interests');
  if (sameCountry) reasons.push('same_country');

  return {
    score: Math.round(raw * 1000) / 1000,
    sharedLanguages,
    sharedInterests,
    reasons,
  };
}

const POOL_PATTERN = /^[a-z0-9_-]{1,64}$/;

/**
 * Redis key for a matchmaking queue pool, e.g. `kismet:mm:queue:random:global`.
 * Pool segments are validated so user input can never forge another key.
 */
export function matchmakingQueueKey(...segments: string[]): string {
  if (segments.length === 0) throw new Error('matchmakingQueueKey needs at least one segment');
  for (const segment of segments) {
    if (!POOL_PATTERN.test(segment)) {
      throw new Error(`Invalid matchmaking queue segment: ${JSON.stringify(segment)}`);
    }
  }
  return `kismet:mm:queue:${segments.join(':')}`;
}
