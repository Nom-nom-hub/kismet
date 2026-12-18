/**
 * Matchmaking rules shared by the queue engine, the API and the browser.
 *
 * This module is pure: no database, no sockets and no private data. It owns
 * compatibility scoring, optional filter rules, recently-met avoidance and
 * queue fairness helpers. The server engine uses these functions so behavior
 * is deterministic and can be unit tested without infrastructure.
 */
export type RegionPreference = 'any' | 'same_country' | 'same_timezone';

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

/** Optional filters a member chooses before joining the queue. */
export interface MatchFilters {
  /** Require at least one shared interest. */
  sharedInterests: boolean;
  /** Require this language code (for example `en`). Null means any language. */
  language: string | null;
  /** Require this shared topic (an interest slug). Null means any topic. */
  topic: string | null;
  /** Geographic preference using coarse profile fields only (country or timezone). */
  region: RegionPreference;
  /** When waiting longer than the widen delay, relax the filters above. */
  widenIfWaiting: boolean;
}

export const DEFAULT_MATCH_FILTERS: MatchFilters = {
  sharedInterests: false,
  language: null,
  topic: null,
  region: 'any',
  widenIfWaiting: true,
};

export const REGION_PREFERENCES: readonly RegionPreference[] = [
  'any',
  'same_country',
  'same_timezone',
];

export interface PreferenceProfile {
  languages: readonly string[];
  /** Interest identifiers (the queue engine uses interest slugs). */
  interestIds: readonly string[];
  countryCode?: string | null;
  /** IANA timezone name, for example `Europe/Lisbon`. Never an exact location. */
  timezone?: string | null;
  /** Optional declared topic slug. */
  topic?: string | null;
}

export type CompatibilityReason =
  'shared_language' | 'shared_interests' | 'shared_topic' | 'same_country' | 'close_timezone';

export interface CompatibilityResult {
  /** 0..1, rounded to three decimals. Higher means more shared signals. */
  score: number;
  sharedLanguages: string[];
  sharedInterests: string[];
  sharedTopic: string | null;
  reasons: CompatibilityReason[];
}

/** Weights for the four compatibility signals (sum = 1). */
export const MATCH_WEIGHTS = {
  interests: 0.35,
  language: 0.25,
  topic: 0.2,
  region: 0.2,
} as const;

function normalizeTags(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))];
}

/** UTC offset of an IANA timezone in minutes at a given instant. */
export function timezoneOffsetMinutes(timezone: string, at: Date = new Date()): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'longOffset',
    }).formatToParts(at);
    const name = parts.find((part) => part.type === 'timeZoneName')?.value ?? '';
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
    if (!match) return name === 'GMT' ? 0 : null;
    const sign = match[1] === '-' ? -1 : 1;
    return sign * (Number(match[2]) * 60 + Number(match[3]));
  } catch {
    return null;
  }
}

/**
 * Closeness of two timezones: 1 for the same offset, falling to 0 at 12 hours apart.
 * Unknown timezones get a neutral 0.5 so members who skipped the field still match.
 */
export function timezoneCloseness(
  a: string | null | undefined,
  b: string | null | undefined,
  at: Date = new Date(),
): number {
  if (!a || !b) return 0.5;
  const offsetA = timezoneOffsetMinutes(a, at);
  const offsetB = timezoneOffsetMinutes(b, at);
  if (offsetA === null || offsetB === null) return 0.5;
  const diffHours = Math.abs(offsetA - offsetB) / 60;
  return Math.max(0, 1 - Math.min(diffHours, 12) / 12);
}

function regionPreferenceOf(
  input: RegionPreference | Pick<MatchPreferences, 'regionPreference'>,
): RegionPreference {
  return typeof input === 'string' ? input : input.regionPreference;
}

/**
 * Region rule. `same_country` and `same_timezone` hard-filter only when both users
 * declared the field; an unknown field never blocks a match.
 */
export function passesRegionRule(
  a: PreferenceProfile,
  b: PreferenceProfile,
  preferences: Pick<MatchPreferences, 'regionPreference'> | RegionPreference,
  at: Date = new Date(),
): boolean {
  const region = regionPreferenceOf(preferences);
  if (region === 'any') return true;
  if (region === 'same_country') {
    if (!a.countryCode || !b.countryCode) return true;
    return a.countryCode.toUpperCase() === b.countryCode.toUpperCase();
  }
  if (!a.timezone || !b.timezone) return true;
  const offsetA = timezoneOffsetMinutes(a.timezone, at);
  const offsetB = timezoneOffsetMinutes(b.timezone, at);
  if (offsetA === null || offsetB === null) return true;
  return Math.abs(offsetA - offsetB) <= 60;
}

/**
 * Deterministic, symmetric compatibility score used to rank candidate matches.
 * Signals: shared interests (Jaccard), shared languages, shared topic and
 * timezone/region closeness. Symmetric means score(a, b) === score(b, a).
 */
export function scoreCompatibility(
  a: PreferenceProfile,
  b: PreferenceProfile,
  preferences: MatchPreferences = DEFAULT_MATCH_PREFERENCES,
  at: Date = new Date(),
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

  const topicA = a.topic?.trim().toLowerCase() || null;
  const topicB = b.topic?.trim().toLowerCase() || null;
  const sharedTopic = topicA !== null && topicA === topicB ? topicA : null;
  const topicScore = sharedTopic ? 1 : 0;

  const countryA = a.countryCode?.toUpperCase() || null;
  const countryB = b.countryCode?.toUpperCase() || null;
  const sameCountry = countryA !== null && countryA === countryB;
  const countryScore = sameCountry ? 1 : countryA && countryB ? 0 : 0.5;
  const tzScore = timezoneCloseness(a.timezone, b.timezone, at);
  const regionScore = 0.5 * countryScore + 0.5 * tzScore;

  const raw =
    MATCH_WEIGHTS.language * languageScore +
    MATCH_WEIGHTS.interests * interestScore +
    MATCH_WEIGHTS.topic * topicScore +
    MATCH_WEIGHTS.region * regionScore;

  const reasons: CompatibilityReason[] = [];
  if (sharedLanguages.length > 0) reasons.push('shared_language');
  if (sharedInterests.length > 0) reasons.push('shared_interests');
  if (sharedTopic) reasons.push('shared_topic');
  if (sameCountry) reasons.push('same_country');
  if (tzScore >= 0.75) reasons.push('close_timezone');

  return {
    score: Math.round(raw * 1000) / 1000,
    sharedLanguages,
    sharedInterests,
    sharedTopic,
    reasons,
  };
}

/** One side's hard filters against a candidate profile and the candidate's filters. */
export function passesFiltersForSide(
  me: PreferenceProfile,
  other: PreferenceProfile,
  filters: MatchFilters,
  at: Date = new Date(),
): boolean {
  const myInterests = normalizeTags(me.interestIds);
  const theirInterests = normalizeTags(other.interestIds);

  if (filters.sharedInterests) {
    if (!myInterests.some((interest) => theirInterests.includes(interest))) return false;
  }
  if (filters.language) {
    const language = filters.language.trim().toLowerCase();
    if (
      !normalizeTags(me.languages).includes(language) ||
      !normalizeTags(other.languages).includes(language)
    ) {
      return false;
    }
  }
  if (filters.topic) {
    const topic = filters.topic.trim().toLowerCase();
    if (!myInterests.includes(topic) || !theirInterests.includes(topic)) return false;
  }
  return passesRegionRule(me, other, { regionPreference: filters.region }, at);
}

/** Both members' filters must hold. Filters are optional; empty filters match anyone. */
export function areFiltersCompatible(
  a: PreferenceProfile,
  filtersA: MatchFilters,
  b: PreferenceProfile,
  filtersB: MatchFilters,
  at: Date = new Date(),
): boolean {
  return passesFiltersForSide(a, b, filtersA, at) && passesFiltersForSide(b, a, filtersB, at);
}

/** Relaxes the optional filters once a member has waited past the widen delay. */
export function relaxFilters(filters: MatchFilters): MatchFilters {
  return {
    sharedInterests: false,
    language: null,
    topic: null,
    region: 'any',
    widenIfWaiting: filters.widenIfWaiting,
  };
}

export function effectiveFilters(
  filters: MatchFilters,
  waitedMs: number,
  widenAfterMs: number,
): { filters: MatchFilters; widened: boolean } {
  if (
    filters.widenIfWaiting &&
    widenAfterMs >= 0 &&
    waitedMs >= widenAfterMs &&
    !isRelaxed(filters)
  ) {
    return { filters: relaxFilters(filters), widened: true };
  }
  return { filters, widened: false };
}

export function isRelaxed(filters: MatchFilters): boolean {
  return (
    !filters.sharedInterests &&
    filters.language === null &&
    filters.topic === null &&
    filters.region === 'any'
  );
}

/** True when the filters narrow the pool (the member should see the honest no-match state). */
export function hasRestrictiveFilters(filters: MatchFilters): boolean {
  return (
    filters.sharedInterests ||
    filters.language !== null ||
    filters.topic !== null ||
    filters.region !== 'any'
  );
}

/** Maps filters to the `match_kind` stored on the match row. */
export function matchKindFromFilters(
  filters: MatchFilters,
): 'random' | 'interest' | 'language' | 'topic' | 'region' {
  if (filters.topic) return 'topic';
  if (filters.sharedInterests) return 'interest';
  if (filters.language) return 'language';
  if (filters.region !== 'any') return 'region';
  return 'random';
}

/** FIFO pool ordering: earlier joins first, sequence breaks timestamp ties. */
export interface QueueCandidate<T> {
  profile: T;
  filters: MatchFilters;
  joinedAt: Date;
  joinedSeq: number;
}

export interface AvoidanceOptions {
  /** Pairs met within this window are never rematched. */
  avoidWindowMs: number;
  /** Pairs met within this window are deprioritized (escalating preference). */
  escalationWindowMs: number;
}

export const DEFAULT_AVOIDANCE: AvoidanceOptions = {
  avoidWindowMs: 120 * 60 * 1000,
  escalationWindowMs: 7 * 24 * 60 * 60 * 1000,
};

export interface Encounter {
  metAt: Date;
  count: number;
}

export type AvoidanceTier = 'blocked' | 'discouraged' | 'clear';

/** Recently-met rule with escalating preference. */
export function avoidanceTier(
  encounters: readonly Encounter[],
  now: Date,
  options: AvoidanceOptions = DEFAULT_AVOIDANCE,
): AvoidanceTier {
  let tier: AvoidanceTier = 'clear';
  for (const encounter of encounters) {
    const age = now.getTime() - encounter.metAt.getTime();
    if (age < options.avoidWindowMs) return 'blocked';
    if (age < options.escalationWindowMs) tier = 'discouraged';
  }
  return tier;
}

/** Score deduction for repeated encounters inside the escalation window (0, 0.1..0.3). */
export function avoidancePenalty(
  encounters: readonly Encounter[],
  now: Date,
  options: AvoidanceOptions = DEFAULT_AVOIDANCE,
): number {
  if (avoidanceTier(encounters, now, options) === 'blocked') return 1;
  let total = 0;
  for (const encounter of encounters) {
    const age = now.getTime() - encounter.metAt.getTime();
    if (age >= 0 && age < options.escalationWindowMs) total += Math.max(1, encounter.count);
  }
  return Math.min(0.3, Math.round(total * 0.1 * 1000) / 1000);
}

export interface RatedCandidate<T> {
  candidate: QueueCandidate<T>;
  tier: AvoidanceTier;
}

/**
 * FIFO fairness within compatibility: the longest-waiting compatible candidate wins.
 * Members met inside the avoid window are skipped; members met inside the escalation
 * window are only chosen when no clear candidate exists (recent encounters first).
 * Equal tiers are ordered by join time, then join sequence.
 */
export function selectFifoMatch<T>(
  me: { profile: T; filters: MatchFilters },
  candidates: readonly QueueCandidate<T>[],
  encountersFor: (candidate: T) => readonly Encounter[],
  now: Date,
  options: {
    widenAfterMs: number;
    avoidance?: AvoidanceOptions;
    isCompatible?: (a: T, filtersA: MatchFilters, b: T, filtersB: MatchFilters) => boolean;
    /**
     * Optional opt-in ranking score (Phase 9). Return null when the candidate is not
     * eligible for advanced ranking. Only the oldest `rankWindow` compatible candidates
     * are reordered; ties keep FIFO order.
     */
    rank?: (candidate: T) => number | null;
    rankWindow?: number;
  },
): { candidate: QueueCandidate<T>; widened: boolean } | null {
  const avoidance = options.avoidance ?? DEFAULT_AVOIDANCE;
  const clear: RatedCandidate<T>[] = [];
  const discouraged: RatedCandidate<T>[] = [];
  for (const candidate of candidates) {
    const waited = now.getTime() - candidate.joinedAt.getTime();
    const theirs = effectiveFilters(candidate.filters, waited, options.widenAfterMs);
    if (
      options.isCompatible &&
      !options.isCompatible(me.profile, me.filters, candidate.profile, theirs.filters)
    ) {
      continue;
    }
    const tier = avoidanceTier(encountersFor(candidate.profile), now, avoidance);
    if (tier === 'blocked') continue;
    const rated = { candidate, tier };
    if (tier === 'clear') clear.push(rated);
    else discouraged.push(rated);
  }
  const pool = clear.length > 0 ? clear : discouraged;
  if (pool.length === 0) return null;
  pool.sort((a, b) => {
    const time = a.candidate.joinedAt.getTime() - b.candidate.joinedAt.getTime();
    if (time !== 0) return time;
    return a.candidate.joinedSeq - b.candidate.joinedSeq;
  });
  let winner = pool[0]!;
  if (options.rank && pool.length > 1) {
    const windowSize = Math.max(
      1,
      Math.min(options.rankWindow ?? ADVANCED_FIFO_WINDOW, pool.length),
    );
    let best: RatedCandidate<T> | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const rated of pool.slice(0, windowSize)) {
      const score = options.rank(rated.candidate.profile);
      if (score === null || !Number.isFinite(score)) continue;
      if (score > bestScore) {
        bestScore = score;
        best = rated;
      }
    }
    if (best) winner = best;
  }
  const waited = now.getTime() - winner.candidate.joinedAt.getTime();
  const widened = effectiveFilters(winner.candidate.filters, waited, options.widenAfterMs).widened;
  return { candidate: winner.candidate, widened };
}

/**
 * Phase 9 opt-in advanced matching weights. Applied only when both members chose
 * advanced matching in their matchmaking preferences. Weights sum to 1.
 *
 * - compatibility: the existing Phase 4 score (interests, language, topic, region)
 * - reputation: average of both members' positive-only reputation, normalised 0..1
 * - sharedInterests: Jaccard overlap of the two profiles' interest slugs
 *
 * Reputation can never lower a base compatibility score to zero, and no signal is
 * negative: the score is always between 0 and 1. Blocks, recently-met avoidance and
 * FIFO fairness are unchanged; ranking only reorders the oldest `ADVANCED_FIFO_WINDOW`
 * compatible candidates, so nobody waits indefinitely behind newer joins.
 */
export const ADVANCED_MATCH_WEIGHTS = {
  compatibility: 0.6,
  reputation: 0.2,
  sharedInterests: 0.2,
} as const;

/** Maximum number of oldest compatible candidates reordered by advanced weights. */
export const ADVANCED_FIFO_WINDOW = 10;

/** Reputation points at which the normalised reputation signal reaches 1. */
export const REPUTATION_SCORE_CAP = 20;

export interface AdvancedScoreInput {
  /** Base compatibility score from scoreCompatibility (0..1). */
  compatibility: number;
  /** Jaccard overlap of shared interest slugs (0..1). */
  sharedInterests: number;
  /** Pair reputation: average of both members' normalised reputation (0..1). */
  reputation: number;
}

/** Normalises positive reputation points to 0..1 (never negative). */
export function reputationScore(points: number): number {
  if (!Number.isFinite(points) || points <= 0) return 0;
  return Math.round(Math.min(1, points / REPUTATION_SCORE_CAP) * 1000) / 1000;
}

/** Jaccard overlap of two interest lists (0..1). */
export function sharedInterestScore(a: readonly string[], b: readonly string[]): number {
  const setA = new Set(normalizeTags(a));
  const setB = new Set(normalizeTags(b));
  const union = new Set([...setA, ...setB]);
  if (union.size === 0) return 0;
  let shared = 0;
  for (const item of setA) if (setB.has(item)) shared += 1;
  return Math.round((shared / union.size) * 1000) / 1000;
}

/** Symmetric opt-in advanced score. Clamps inputs and output to 0..1. */
export function scoreAdvancedCompatibility(input: AdvancedScoreInput): number {
  const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  const raw =
    ADVANCED_MATCH_WEIGHTS.compatibility * clamp(input.compatibility) +
    ADVANCED_MATCH_WEIGHTS.reputation * clamp(input.reputation) +
    ADVANCED_MATCH_WEIGHTS.sharedInterests * clamp(input.sharedInterests);
  return Math.round(clamp(raw) * 1000) / 1000;
}

export interface QueueEstimate {
  position: number;
  estimatedWaitSeconds: number;
}

/** Position (1-based) and a simple honest wait estimate from the average match time. */
export function estimateQueuePosition(aheadCount: number, avgMatchSeconds: number): QueueEstimate {
  const position = Math.max(1, aheadCount + 1);
  const avg = Math.max(1, avgMatchSeconds);
  return {
    position,
    estimatedWaitSeconds: Math.round((position - 1) * avg + avg / 2),
  };
}

export type MatchOutcome = 'completed' | 'skipped' | 'expired' | 'peer_left';

/** Maps a call end reason and whether the call was accepted to the stored match outcome. */
export function callEndToMatchOutcome(reason: string, wasAccepted: boolean): MatchOutcome {
  switch (reason) {
    case 'hangup':
      return wasAccepted ? 'completed' : 'skipped';
    case 'skipped':
    case 'rejected':
    case 'cancelled':
    case 'no_answer':
    case 'replaced':
      return 'skipped';
    case 'expired':
      return 'expired';
    case 'peer_left':
    case 'session_ended':
    case 'session_expired':
      return 'peer_left';
    default:
      return 'peer_left';
  }
}

export function outcomeToMatchStatus(
  outcome: MatchOutcome,
): 'ended' | 'skipped' | 'expired' | 'disconnected' {
  if (outcome === 'skipped') return 'skipped';
  if (outcome === 'expired') return 'expired';
  if (outcome === 'peer_left') return 'disconnected';
  return 'ended';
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

/** Redis lock key used for cross-replica pairing coordination when Redis is configured. */
export const MATCHMAKING_LOCK_KEY = 'kismet:mm:pairing_lock';
