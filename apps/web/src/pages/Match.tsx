import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Globe,
  Languages,
  MapPin,
  RefreshCw,
  SkipForward,
  SlidersHorizontal,
  Tag,
  Users,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { Avatar, Badge, Button, Dialog, VideoTile } from '@kismet/ui';
import type { AdvancedMatchingPreferenceDto } from '@kismet/shared';
import type { MatchmakingFiltersPayload, MatchRegionPreference } from '@kismet/realtime';
import { apiRequest, assetUrl, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useCall } from '../lib/call';
import { useMatch } from '../lib/match-context';
import { DEFAULT_FILTERS, hasRestrictiveFilters } from '../lib/match-engine';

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
  'h-11 w-full rounded-md border border-white/10 bg-ink-900 px-3 text-base text-cream-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-400 sm:text-sm';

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
 * Matchmaking screen: one Start action, optional filters tucked behind a sheet, a calm
 * waiting state with a local preview and one big Next when a match is live.
 */
export function Match() {
  const { me } = useAuth();
  const { state, join, leave, widen, skip, reset, setNotice } = useMatch();
  const { localStream, prepareMedia, stopPreview } = useCall();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<MatchmakingFiltersPayload>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const autoStartRef = useRef(false);
  const autoStart = searchParams.get('start') === '1';

  const leaveRef = useRef(leave);
  const phaseRef = useRef(state.phase);
  const stopPreviewRef = useRef(stopPreview);
  useEffect(() => {
    leaveRef.current = leave;
    phaseRef.current = state.phase;
    stopPreviewRef.current = stopPreview;
  });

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

  // Coming from the Home Start button: media is already on, so join straight away. If the
  // page was reloaded with ?start=1 there is no primed stream, so show the normal Start button.
  useEffect(() => {
    if (!autoStart || autoStartRef.current || !state.connected) return;
    autoStartRef.current = true;
    if (!localStream) {
      navigate('/match', { replace: true });
      return;
    }
    setNotice(null);
    void join(DEFAULT_FILTERS);
    navigate('/match', { replace: true });
  }, [autoStart, state.connected, localStream, join, navigate, setNotice]);

  // Leaving the screen while still searching should not leave the camera on or the queue open.
  useEffect(
    () => () => {
      if (phaseRef.current === 'queued') {
        void leaveRef.current();
        stopPreviewRef.current();
      }
    },
    [],
  );

  if (!me) return null;
  const { profile } = me;
  const interests = profile.interests;
  const languages = profile.languages;
  const restrictive = hasRestrictiveFilters(filters);

  const patchFilters = (patch: Partial<MatchmakingFiltersPayload>) => {
    setFilters((current) => ({ ...current, ...patch }));
  };

  const start = async () => {
    if (starting || !state.connected) return;
    setNotice(null);
    if (autoStart) navigate('/match', { replace: true });
    setStarting(true);
    const ready = await prepareMedia();
    if (!ready) {
      setStarting(false);
      return;
    }
    await join(filters);
    setStarting(false);
  };

  const cancelWaiting = async () => {
    await leave();
    stopPreview();
  };

  const closeError = () => {
    reset();
    stopPreview();
  };

  return (
    <div className="flex flex-1 flex-col animate-fade-up" data-testid="match-page">
      {state.notice ? (
        <div
          className="mx-auto mb-4 flex w-full max-w-md items-start justify-between gap-3 rounded-lg border border-white/10 bg-white/5 p-3"
          role="status"
        >
          <p className="min-w-0 flex-1 text-sm text-cream-200">{state.notice}</p>
          <button
            type="button"
            className="-m-1 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-cream-400 hover:bg-white/5 hover:text-cream-100"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div
        className="flex flex-1 flex-col items-center justify-center py-4 text-center"
        data-testid="match-phase"
        data-phase={state.phase}
      >
        {state.phase === 'idle' ? (
          <div className="flex w-full max-w-sm flex-col items-center" data-testid="match-idle">
            <span className="inline-flex size-16 items-center justify-center rounded-full border border-ember-500/30 bg-ember-500/10 text-ember-400">
              <Video className="size-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-3xl text-cream-50 sm:text-4xl">Start matching</h1>
            <p className="mt-2 max-w-xs text-base leading-relaxed text-cream-400">
              Meet someone new in a live 1:1 video chat. Nothing is recorded.
            </p>

            {!state.connected ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-warning-200" role="status">
                <WifiOff className="size-4 shrink-0" aria-hidden="true" />
                {state.reconnecting ? 'Reconnecting…' : 'Connecting…'}
              </p>
            ) : null}

            <Button
              size="lg"
              onClick={() => void start()}
              disabled={!state.connected}
              loading={starting}
              data-testid="match-start"
              leftIcon={<Video className="size-5" aria-hidden="true" />}
              className="mt-6 h-16 w-full max-w-xs gap-3 rounded-full px-8 text-lg shadow-ember"
            >
              Start
            </Button>

            <Button
              variant="ghost"
              size="md"
              onClick={() => setFiltersOpen(true)}
              data-testid="match-filters-open"
              leftIcon={<SlidersHorizontal className="size-4" aria-hidden="true" />}
              className="mt-2"
            >
              Filters
              <span className="ml-1 text-xs font-normal text-cream-500">
                · {filterSummary(filters).join(', ')}
              </span>
            </Button>
            <p className="mt-3 text-xs text-cream-500">
              Your camera and microphone turn on when you tap Start.
            </p>
          </div>
        ) : null}

        {state.phase === 'queued' ? (
          <div
            className="flex w-full max-w-sm flex-col items-center gap-3"
            data-testid="match-looking"
          >
            {localStream ? (
              <div className="w-36 overflow-hidden rounded-lg [@media(max-height:520px)]:hidden">
                <VideoTile
                  name="You"
                  state="live"
                  stream={localStream}
                  mirrored
                  muted
                  className="rounded-lg"
                />
              </div>
            ) : (
              <span className="flex size-14 items-center justify-center rounded-full bg-ember-500/15 text-ember-300 [@media(max-height:520px)]:hidden">
                <Video className="size-6" aria-hidden="true" />
              </span>
            )}
            <div>
              <h2 className="text-2xl text-cream-50 sm:text-3xl">
                {state.noMatch ? 'No match yet' : 'Looking for someone…'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-cream-400">
                {state.noMatch
                  ? 'Nobody fits these filters yet. Keep waiting, or open up the filters.'
                  : 'A call opens by itself when someone is ready to talk.'}
              </p>
            </div>

            {state.noMatch ? (
              <div
                className="flex w-full items-start gap-2.5 rounded-lg border border-warning-500/30 bg-warning-500/10 p-3 text-left"
                role="status"
              >
                <AlertTriangle
                  className="mt-0.5 size-4 shrink-0 text-warning-300"
                  aria-hidden="true"
                />
                <p className="min-w-0 flex-1 text-xs text-cream-300">
                  Opening the filters usually finds someone faster. You stay in line.
                </p>
              </div>
            ) : null}

            <div
              className="flex flex-wrap items-center justify-center gap-1.5"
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

            <div className="mt-2 flex w-full max-w-xs flex-col gap-2">
              {restrictive && !state.widened ? (
                <Button
                  variant="secondary"
                  size="lg"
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
                  Widen filters
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="lg"
                onClick={() => void cancelWaiting()}
                data-testid="match-cancel"
                leftIcon={<X className="size-4" aria-hidden="true" />}
              >
                Cancel
              </Button>
            </div>
            <p className="text-xs text-cream-500">You can only be in one call at a time.</p>
          </div>
        ) : null}

        {state.phase === 'matched' && state.matched ? (
          <div
            className="flex w-full max-w-sm flex-col items-center gap-3"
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
                @{state.matched.peer.username} · Your call is opening.
              </p>
            </div>
            {state.matched.sharedInterests.length > 0 ? (
              <Badge tone="tide">Shared: {state.matched.sharedInterests.join(', ')}</Badge>
            ) : null}
            <Button
              size="lg"
              variant="secondary"
              onClick={() => void skip()}
              data-testid="match-skip"
              leftIcon={<SkipForward className="size-4" aria-hidden="true" />}
            >
              Next
            </Button>
          </div>
        ) : null}

        {state.phase === 'timeout' ? (
          <div className="flex w-full max-w-sm flex-col items-center gap-3">
            <span className="flex size-14 items-center justify-center rounded-full bg-warning-500/15 text-warning-300">
              <Clock className="size-6" aria-hidden="true" />
            </span>
            <h2 className="text-2xl text-cream-50">No one joined in time</h2>
            <p className="text-sm leading-relaxed text-cream-400">
              You left the line. Try again with the same filters or wider ones.
            </p>
            <Button
              size="lg"
              onClick={() => void start()}
              disabled={!state.connected}
              loading={starting}
              data-testid="match-retry"
              leftIcon={<RefreshCw className="size-4" aria-hidden="true" />}
              className="h-14 w-full max-w-xs"
            >
              Try again
            </Button>
          </div>
        ) : null}

        {state.phase === 'error' ? (
          <div className="flex w-full max-w-sm flex-col items-center gap-3">
            <span className="flex size-14 items-center justify-center rounded-full bg-danger-500/15 text-danger-300">
              <AlertTriangle className="size-6" aria-hidden="true" />
            </span>
            <h2 className="text-2xl text-cream-50">Could not start matching</h2>
            <p className="text-sm leading-relaxed text-cream-400">{state.error}</p>
            <Button
              size="lg"
              onClick={closeError}
              data-testid="match-error-close"
              className="h-14 w-full max-w-xs"
            >
              Back
            </Button>
          </div>
        ) : null}
      </div>

      <Dialog
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title="Filters"
        description="Optional. Leave everything open to meet anyone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setFilters(DEFAULT_FILTERS)}>
              Clear filters
            </Button>
            <Button onClick={() => setFiltersOpen(false)}>Done</Button>
          </>
        }
      >
        <fieldset className="space-y-3">
          <legend className="sr-only">Matchmaking filters</legend>

          <label className="flex min-h-11 items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-ember-400"
              checked={filters.sharedInterests}
              disabled={interests.length === 0}
              onChange={(event) => patchFilters({ sharedInterests: event.target.checked })}
            />
            <span className="min-w-0">
              <span className="flex items-center gap-2 text-sm font-medium text-cream-100">
                <Users className="size-4 text-ember-400" aria-hidden="true" />
                Shared interests
              </span>
              <span className="mt-0.5 block text-xs text-cream-400">
                {interests.length === 0
                  ? 'Add interests to your profile to use this filter.'
                  : 'Only meet people who share one of your interests.'}
              </span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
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
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Region filter">
              {REGION_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={filters.region === option.value}
                  onClick={() => patchFilters({ region: option.value })}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm transition-colors ${
                    filters.region === option.value
                      ? 'border-ember-400/60 bg-ember-500/15 font-medium text-ember-200'
                      : 'border-white/10 bg-white/5 text-cream-300 hover:border-white/20 hover:text-cream-100'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-cream-500">
              Uses only your profile country or timezone. No exact location is shared.
            </p>
          </div>

          <label className="flex min-h-11 items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-ember-400"
              checked={filters.widenIfWaiting}
              onChange={(event) => patchFilters({ widenIfWaiting: event.target.checked })}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-cream-100">Widen if waiting</span>
              <span className="mt-0.5 block text-xs text-cream-400">
                {restrictive
                  ? 'Open the filters by itself after a short wait.'
                  : 'Your filters are open, so there is nothing to widen.'}
              </span>
            </span>
          </label>

          <div className="rounded-lg border border-white/10 bg-ink-850 p-3">
            <label className="flex min-h-11 items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-5 accent-ember-400"
                checked={advancedQuery.data?.enabled ?? false}
                disabled={!advancedQuery.data || advancedMutation.isPending}
                onChange={(event) => advancedMutation.mutate(event.target.checked)}
                data-testid="advanced-matching-toggle"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-cream-100">Smarter matching</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  {advancedQuery.isPending
                    ? 'Loading preference…'
                    : advancedQuery.isError
                      ? 'Could not load this preference.'
                      : advancedQuery.data.note}
                </span>
                {advancedQuery.data ? (
                  <span className="mt-1 block text-xs text-cream-500">
                    Applies only when both people turn it on. FIFO window:{' '}
                    {advancedQuery.data.fifoWindow}. Weights: compatibility{' '}
                    {advancedQuery.data.weights.compatibility}, reputation{' '}
                    {advancedQuery.data.weights.reputation}, shared interests{' '}
                    {advancedQuery.data.weights.sharedInterests}.
                  </span>
                ) : null}
              </span>
            </label>
          </div>

          {interests.length === 0 || languages.length === 0 ? (
            <p className="text-xs text-cream-400">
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
        </fieldset>
      </Dialog>
    </div>
  );
}
