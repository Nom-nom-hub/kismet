import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Globe,
  Languages,
  MapPin,
  RefreshCw,
  SkipForward,
  Sparkles,
  Tag,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, Panel } from '@kismet/ui';
import type { AdvancedMatchingPreferenceDto } from '@kismet/shared';
import type { MatchmakingFiltersPayload, MatchRegionPreference } from '@kismet/realtime';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { assetUrl } from '../lib/api';
import { useMatch } from '../lib/match-context';
import { DEFAULT_FILTERS, formatWait, hasRestrictiveFilters } from '../lib/match-engine';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  ja: 'Japanese',
  pt: 'Portuguese',
  de: 'German',
};

function languageLabel(code: string): string {
  return LANGUAGE_NAMES[code] ?? code.toUpperCase();
}

const REGION_OPTIONS: Array<{ value: MatchRegionPreference; label: string }> = [
  { value: 'any', label: 'Anywhere' },
  { value: 'same_country', label: 'Same country' },
  { value: 'same_timezone', label: 'Similar timezone' },
];

const selectClass =
  'w-full rounded-md border border-white/10 bg-ink-900 px-3 py-2 text-sm text-cream-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-400';

function filterSummary(filters: MatchmakingFiltersPayload): string[] {
  const parts: string[] = [];
  if (filters.sharedInterests) parts.push('Shared interests');
  if (filters.language) parts.push(languageLabel(filters.language));
  if (filters.topic) parts.push(`Topic: ${filters.topic}`);
  if (filters.region === 'same_country') parts.push('Same country');
  if (filters.region === 'same_timezone') parts.push('Similar timezone');
  return parts.length > 0 ? parts : ['Anyone'];
}

/**
 * Matchmaking page: choose optional filters, wait with live position and wait estimate,
 * widen, cancel, skip and hand off into the existing 1:1 call UI automatically.
 * Uses Nocturne tokens and @kismet/ui components only.
 */
export function Match() {
  const { me } = useAuth();
  const { state, join, leave, widen, skip, setNotice } = useMatch();
  const [filters, setFilters] = useState<MatchmakingFiltersPayload>(DEFAULT_FILTERS);
  const queryClient = useQueryClient();
  const advancedQuery = useQuery({
    queryKey: ['advanced-matching'],
    queryFn: () => apiRequest<AdvancedMatchingPreferenceDto>('/api/v1/me/matching/advanced'),
  });
  const advancedMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      apiRequest<AdvancedMatchingPreferenceDto>('/api/v1/me/matching/advanced', {
        method: 'PUT',
        body: { enabled },
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(['advanced-matching'], data);
    },
    onError: (error) => {
      setNotice(isApiError(error) ? error.message : 'Could not save the matching preference.');
    },
  });

  if (!me) return null;
  const { profile } = me;
  const interests = profile.interests;
  const languages = profile.languages;
  const restrictive = hasRestrictiveFilters(filters);

  const patchFilters = (patch: Partial<MatchmakingFiltersPayload>) => {
    setFilters((current) => ({ ...current, ...patch }));
  };

  const start = () => {
    setNotice(null);
    void join(filters);
  };

  return (
    <div className="animate-fade-up" data-testid="match-page">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Meet someone new
        </p>
        <h1 className="text-3xl text-cream-50 sm:text-4xl">Start matching</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-cream-400">
          Meet another member for a spontaneous 1:1 video call. Choose no filters to meet anyone, or
          narrow the pool. Calls are never recorded, and your exact location is never used.
        </p>
      </div>

      {!state.connected ? (
        <div
          className="mt-5 flex items-start gap-3 rounded-lg border border-warning-500/30 bg-warning-500/10 p-4"
          role="status"
        >
          <WifiOff className="mt-0.5 size-4 shrink-0 text-warning-300" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-warning-200">
              {state.reconnecting ? 'Reconnecting to matchmaking…' : 'Connecting to matchmaking…'}
            </p>
            <p className="mt-0.5 text-xs text-cream-300">
              {state.reconnecting
                ? 'Your place in the queue and any active match are kept for a short grace window.'
                : 'This usually takes a second.'}
            </p>
          </div>
        </div>
      ) : null}

      {state.notice ? (
        <div
          className="mt-5 flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-white/5 p-4"
          role="status"
        >
          <p className="text-sm text-cream-200">{state.notice}</p>
          <button
            type="button"
            className="rounded-full p-1 text-cream-400 hover:text-cream-100"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
        <Panel className="p-5 sm:p-6" data-testid="match-phase" data-phase={state.phase}>
          {state.phase === 'idle' ? (
            <div>
              <h2 className="text-xl text-cream-50">Choose your filters</h2>
              <p className="mt-1 text-sm text-cream-400">
                Every filter is optional. Filters come from your profile only.
              </p>

              <fieldset className="mt-5 space-y-4">
                <legend className="sr-only">Matchmaking filters</legend>

                <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-ember-400"
                    checked={filters.sharedInterests}
                    disabled={interests.length === 0}
                    onChange={(event) => patchFilters({ sharedInterests: event.target.checked })}
                  />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-medium text-cream-100">
                      <Users className="size-4 text-ember-400" aria-hidden="true" />
                      Shared interests
                    </span>
                    <span className="mt-0.5 block text-xs text-cream-400">
                      {interests.length === 0
                        ? 'Add interests to your profile to use this filter.'
                        : 'Only match members who share at least one of your interests.'}
                    </span>
                  </span>
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-xs text-cream-400">
                    <span className="flex items-center gap-1.5">
                      <Languages className="size-3.5 text-tide-300" aria-hidden="true" />
                      Language
                    </span>
                    <select
                      className={selectClass}
                      aria-label="Language filter"
                      value={filters.language ?? ''}
                      disabled={languages.length === 0}
                      onChange={(event) => patchFilters({ language: event.target.value || null })}
                    >
                      <option value="">Any language</option>
                      {languages.map((code) => (
                        <option key={code} value={code}>
                          {languageLabel(code)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs text-cream-400">
                    <span className="flex items-center gap-1.5">
                      <Tag className="size-3.5 text-iris-300" aria-hidden="true" />
                      Topic
                    </span>
                    <select
                      className={selectClass}
                      aria-label="Topic filter"
                      value={filters.topic ?? ''}
                      disabled={interests.length === 0}
                      onChange={(event) => patchFilters({ topic: event.target.value || null })}
                    >
                      <option value="">Any topic</option>
                      {interests.map((interest) => (
                        <option key={interest.id} value={interest.slug}>
                          {interest.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <p className="flex items-center gap-1.5 text-xs text-cream-400">
                    <MapPin className="size-3.5 text-ember-400" aria-hidden="true" />
                    Region
                  </p>
                  <div
                    className="mt-2 flex flex-wrap gap-2"
                    role="group"
                    aria-label="Region filter"
                  >
                    {REGION_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={filters.region === option.value}
                        onClick={() => patchFilters({ region: option.value })}
                        className={
                          filters.region === option.value
                            ? 'rounded-full border border-ember-400/60 bg-ember-500/15 px-3 py-1.5 text-xs font-medium text-ember-200'
                            : 'rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-cream-300 hover:border-white/20 hover:text-cream-100'
                        }
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-cream-500">
                    Uses only your profile country or timezone. No exact location is shared.
                  </p>
                </div>

                <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-ember-400"
                    checked={filters.widenIfWaiting}
                    onChange={(event) => patchFilters({ widenIfWaiting: event.target.checked })}
                  />
                  <span>
                    <span className="block text-sm font-medium text-cream-100">
                      Widen if waiting
                    </span>
                    <span className="mt-0.5 block text-xs text-cream-400">
                      {restrictive
                        ? 'If nothing fits after a short wait, relax your filters automatically.'
                        : 'Your filters are open, so there is nothing to widen.'}
                    </span>
                  </span>
                </label>
              </fieldset>

              <div className="rounded-lg border border-white/10 bg-ink-850 p-3">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-ember-400"
                    checked={advancedQuery.data?.enabled ?? false}
                    disabled={!advancedQuery.data || advancedMutation.isPending}
                    onChange={(event) => advancedMutation.mutate(event.target.checked)}
                    data-testid="advanced-matching-toggle"
                  />
                  <span>
                    <span className="block text-sm font-medium text-cream-100">
                      Advanced matching (opt-in)
                    </span>
                    <span className="mt-0.5 block text-xs text-cream-400">
                      {advancedQuery.isPending
                        ? 'Loading preference…'
                        : advancedQuery.isError
                          ? 'Could not load this preference.'
                          : advancedQuery.data.note}
                    </span>
                    {advancedQuery.data ? (
                      <span className="mt-1 block text-xs text-cream-500">
                        Weights: compatibility {advancedQuery.data.weights.compatibility},
                        reputation {advancedQuery.data.weights.reputation}, shared interests{' '}
                        {advancedQuery.data.weights.sharedInterests}. FIFO window:{' '}
                        {advancedQuery.data.fifoWindow}. Applies only when both people opt in.
                      </span>
                    ) : null}
                  </span>
                </label>
              </div>

              {interests.length === 0 || languages.length === 0 ? (
                <p className="mt-4 text-xs text-cream-400">
                  For better filters, add more to your{' '}
                  <Link
                    to="/settings/profile"
                    className="text-ember-400 underline-offset-2 hover:underline"
                  >
                    profile
                  </Link>
                  .
                </p>
              ) : null}

              <div className="mt-6">
                <Button
                  onClick={start}
                  disabled={!state.connected}
                  data-testid="match-start"
                  leftIcon={<Sparkles className="size-4" aria-hidden="true" />}
                >
                  Start matching
                </Button>
              </div>
            </div>
          ) : null}

          {state.phase === 'queued' ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-ember-500/15 text-ember-300">
                <Sparkles className="size-6" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                  {state.noMatch ? 'No match right now' : 'Looking for someone'}
                </p>
                <h2 className="mt-1 text-2xl text-cream-50">
                  {state.noMatch ? 'Keep waiting or widen your filters' : 'You are in the queue'}
                </h2>
                <p className="mt-1 text-sm text-cream-400">
                  {state.noMatch
                    ? 'Nothing matches your filters yet. You can keep waiting, or widen the filters to meet more people.'
                    : 'We will open a call automatically when a compatible member joins.'}
                </p>
              </div>

              {state.noMatch ? (
                <div
                  className="flex w-full max-w-md items-start gap-3 rounded-lg border border-warning-500/30 bg-warning-500/10 p-3 text-left"
                  role="status"
                >
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-warning-300"
                    aria-hidden="true"
                  />
                  <p className="text-xs text-cream-300">
                    Broadening filters usually helps. Widening keeps you in the queue.
                  </p>
                </div>
              ) : null}

              <div className="grid w-full max-w-md grid-cols-2 gap-3">
                <div className="rounded-lg border border-white/10 bg-ink-850 p-3">
                  <p className="text-xs text-cream-400">Position</p>
                  <p className="mt-1 text-2xl text-cream-50" data-testid="match-position">
                    #{state.position ?? 1}
                  </p>
                </div>
                <div className="rounded-lg border border-white/10 bg-ink-850 p-3">
                  <p className="flex items-center justify-center gap-1 text-xs text-cream-400">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Estimated wait
                  </p>
                  <p className="mt-1 text-sm font-medium text-cream-100" data-testid="match-wait">
                    {formatWait(state.estimatedWaitSeconds)}
                  </p>
                </div>
              </div>

              <div
                className="flex flex-wrap items-center justify-center gap-2"
                aria-label="Active filters"
              >
                {filterSummary(state.filters).map((part) => (
                  <Badge key={part} tone={state.widened ? 'tide' : 'neutral'}>
                    {part}
                  </Badge>
                ))}
                {state.widened ? <Badge tone="tide">Filters widened</Badge> : null}
              </div>

              {state.reconnecting ? (
                <p className="flex items-center gap-2 text-xs text-warning-200" role="status">
                  <RefreshCw className="size-3.5 animate-spin" aria-hidden="true" />
                  Connection lost. Reconnecting and keeping your place…
                </p>
              ) : null}

              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  variant="secondary"
                  onClick={() => void leave()}
                  data-testid="match-cancel"
                  leftIcon={<X className="size-4" aria-hidden="true" />}
                >
                  Cancel waiting
                </Button>
                {hasRestrictiveFilters(state.filters) && !state.widened ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setFilters({
                        ...filters,
                        sharedInterests: false,
                        language: null,
                        topic: null,
                        region: 'any',
                      });
                      void widen();
                    }}
                    data-testid="match-widen"
                    leftIcon={<Globe className="size-4" aria-hidden="true" />}
                  >
                    Widen filters now
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-cream-500">
                You can only be in one queue or match at a time.
              </p>
            </div>
          ) : null}

          {state.phase === 'matched' && state.matched ? (
            <div
              className="flex flex-col items-center gap-4 py-2 text-center"
              data-testid="match-matched"
            >
              <Avatar
                name={state.matched.peer.displayName}
                src={assetUrl(state.matched.peer.avatarUrl)}
                size="xl"
              />
              <div>
                <p className="text-xs font-medium tracking-[0.12em] text-tide-300 uppercase">
                  It is a match
                </p>
                <h2 className="mt-1 text-2xl text-cream-50">
                  You matched with {state.matched.peer.displayName}
                </h2>
                <p className="mt-1 text-sm text-cream-400">
                  @{state.matched.peer.username} · Your call is opening automatically.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {state.matched.sharedInterests.length > 0 ? (
                  <Badge tone="tide">Shared: {state.matched.sharedInterests.join(', ')}</Badge>
                ) : (
                  <Badge tone="neutral">No shared interests filter</Badge>
                )}
                {state.matched.commonLanguage ? (
                  <Badge tone="neutral">
                    Language: {languageLabel(state.matched.commonLanguage)}
                  </Badge>
                ) : null}
              </div>
              <p className="max-w-md text-xs text-cream-500">
                If you want someone new, skip this match. Skips are limited per day.
              </p>
              <Button
                variant="secondary"
                onClick={() => void skip()}
                data-testid="match-skip"
                leftIcon={<SkipForward className="size-4" aria-hidden="true" />}
              >
                Skip to next match
              </Button>
            </div>
          ) : null}

          {state.phase === 'timeout' ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-warning-500/15 text-warning-300">
                <Clock className="size-6" aria-hidden="true" />
              </span>
              <h2 className="text-xl text-cream-50">No one joined in time</h2>
              <p className="max-w-md text-sm text-cream-400">
                Your wait timed out and you left the queue. You can try again, with the same filters
                or wider ones.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Button
                  onClick={start}
                  disabled={!state.connected}
                  data-testid="match-retry"
                  leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}
                >
                  Try again
                </Button>
              </div>
            </div>
          ) : null}

          {state.phase === 'error' ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-danger-500/15 text-danger-300">
                <AlertTriangle className="size-6" aria-hidden="true" />
              </span>
              <h2 className="text-xl text-cream-50">Matching could not start</h2>
              <p className="max-w-md text-sm text-cream-400">{state.error}</p>
              <Button
                variant="secondary"
                onClick={() => setNotice(null)}
                data-testid="match-error-close"
                leftIcon={<X className="size-4" aria-hidden="true" />}
              >
                Back to filters
              </Button>
            </div>
          ) : null}
        </Panel>

        <div className="space-y-4">
          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">How matching works</h2>
            <ul className="mt-4 space-y-3 text-sm text-cream-400">
              <li className="flex gap-2.5">
                <Users className="mt-0.5 size-4 shrink-0 text-ember-400" aria-hidden="true" />
                <span>
                  Members who wait longer are matched first when both sides fit, so nobody is
                  starved by newer joins.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Globe className="mt-0.5 size-4 shrink-0 text-tide-300" aria-hidden="true" />
                <span>
                  No filters? You match any eligible member. Narrow filters may wait longer; the
                  queue tells you honestly when nothing fits.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Clock className="mt-0.5 size-4 shrink-0 text-iris-300" aria-hidden="true" />
                <span>
                  Recently met members are not matched again for a while. Blocked members are never
                  matched.
                </span>
              </li>
            </ul>
          </Panel>
          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Safety</h2>
            <p className="mt-3 text-sm leading-relaxed text-cream-400">
              Calls go peer to peer, or through a relay when needed. Nothing is recorded. Only your
              display name, avatar, shared interests and common language are shared when you match.
            </p>
            <p className="mt-3 text-xs text-cream-500">
              Banned, suspended or restricted accounts cannot join matchmaking. Blocked pairs are
              never matched in either direction.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
