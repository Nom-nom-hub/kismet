import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarHeart, Languages, Star } from 'lucide-react';
import type {
  CommunityActivityDto,
  CommunityActivityListResponse,
  DailyActivityResponse,
  LanguageExchangePreferenceDto,
} from '@kismet/shared';
import { Badge, Button, ErrorState, LoadingState, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

const KIND_LABEL: Record<CommunityActivityDto['kind'], string> = {
  themed_room: 'Themed room',
  group_activity: 'Group activity',
  language_exchange: 'Language exchange',
  event: 'Event',
};

const KINDS: Array<{ value: CommunityActivityDto['kind'] | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'group_activity', label: 'Group activities' },
  { value: 'themed_room', label: 'Themed rooms' },
  { value: 'event', label: 'Events' },
  { value: 'language_exchange', label: 'Language exchange' },
];

const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

function ActivityCard({
  activity,
  onToggleFavorite,
  pending,
  testId,
}: {
  activity: CommunityActivityDto;
  onToggleFavorite: (activity: CommunityActivityDto) => void;
  pending: boolean;
  testId?: string;
}) {
  const slug = testId ?? activity.slug;
  return (
    <Panel
      className="flex h-full flex-col justify-between gap-3 p-4"
      data-testid={`activity-${slug}`}
    >
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="iris">{KIND_LABEL[activity.kind]}</Badge>
          {activity.interestSlug ? <Badge tone="neutral">{activity.interestSlug}</Badge> : null}
          {activity.languageCode ? (
            <Badge tone="tide">{activity.languageCode.toUpperCase()}</Badge>
          ) : null}
        </div>
        <h3 className="mt-2 text-lg text-cream-50">{activity.title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-cream-400">{activity.description}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={activity.ctaPath}
          className="text-sm text-ember-400 underline-offset-2 hover:underline"
        >
          Open
        </Link>
        <Button
          size="sm"
          variant={activity.favorited ? 'primary' : 'secondary'}
          loading={pending}
          onClick={() => onToggleFavorite(activity)}
          aria-pressed={activity.favorited}
          data-testid={`favorite-${slug}`}
          leftIcon={<Star className="size-3.5" aria-hidden="true" />}
        >
          {activity.favorited
            ? `Favorited (${activity.favoriteCount})`
            : `Favorite (${activity.favoriteCount})`}
        </Button>
      </div>
    </Panel>
  );
}

function LanguageExchangeForm({ initial }: { initial: LanguageExchangePreferenceDto }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [nativeLanguage, setNativeLanguage] = useState(initial.nativeLanguage ?? '');
  const [learningLanguage, setLearningLanguage] = useState(initial.learningLanguage ?? '');
  const [languageError, setLanguageError] = useState('');
  const saveLanguage = useMutation({
    mutationFn: () =>
      apiRequest<LanguageExchangePreferenceDto>('/api/v1/me/language-exchange', {
        method: 'PUT',
        body: {
          enabled,
          nativeLanguage: nativeLanguage.trim().toLowerCase(),
          learningLanguage: learningLanguage.trim() ? learningLanguage.trim().toLowerCase() : null,
        },
      }),
    onSuccess: (data) => {
      setLanguageError('');
      queryClient.setQueryData(['language-exchange'], data);
      toast({ title: 'Language exchange preference saved', variant: 'success' });
    },
    onError: (error) =>
      setLanguageError(isApiError(error) ? error.message : 'Could not save the preference.'),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setLanguageError('');
    const native = nativeLanguage.trim().toLowerCase();
    const learning = learningLanguage.trim().toLowerCase();
    if (!LANGUAGE_PATTERN.test(native)) {
      setLanguageError('Use a two-letter language code such as en, pt or ja.');
      return;
    }
    if (learning && !LANGUAGE_PATTERN.test(learning)) {
      setLanguageError('Use a two-letter language code such as es, fr or ko.');
      return;
    }
    if (learning && learning === native) {
      setLanguageError('Choose a language different from your native language.');
      return;
    }
    saveLanguage.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-3">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-ember-400"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
          data-testid="language-enabled"
        />
        <span>
          <span className="block text-sm font-medium text-cream-100">
            I am open to language exchange
          </span>
          <span className="mt-0.5 block text-xs text-cream-400">
            Show this preference when you look at language exchange activities.
          </span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm text-cream-200">
          Native language
          <input
            className="h-10 rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
            value={nativeLanguage}
            onChange={(event) => setNativeLanguage(event.target.value)}
            placeholder="en"
            maxLength={8}
            data-testid="language-native"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm text-cream-200">
          Learning (optional)
          <input
            className="h-10 rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
            value={learningLanguage}
            onChange={(event) => setLearningLanguage(event.target.value)}
            placeholder="es"
            maxLength={8}
            data-testid="language-learning"
          />
        </label>
      </div>
      {languageError ? (
        <p role="alert" className="text-sm text-danger-300">
          {languageError}
        </p>
      ) : null}
      <Button type="submit" loading={saveLanguage.isPending} data-testid="language-save">
        Save language preference
      </Button>
    </form>
  );
}

export function Activities() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [kind, setKind] = useState<CommunityActivityDto['kind'] | ''>('');
  const dailyQuery = useQuery({
    queryKey: ['activity-daily'],
    queryFn: () => apiRequest<DailyActivityResponse>('/api/v1/activities/daily'),
  });
  const listQuery = useQuery({
    queryKey: ['activities', kind],
    queryFn: () =>
      apiRequest<CommunityActivityListResponse>(`/api/v1/activities${kind ? `?kind=${kind}` : ''}`),
  });
  const languageQuery = useQuery({
    queryKey: ['language-exchange'],
    queryFn: () => apiRequest<LanguageExchangePreferenceDto>('/api/v1/me/language-exchange'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['activities'] });
    void queryClient.invalidateQueries({ queryKey: ['activity-daily'] });
  };

  const favorite = useMutation({
    mutationFn: (activity: CommunityActivityDto) =>
      apiRequest(`/api/v1/activities/${activity.id}/favorite`, {
        method: activity.favorited ? 'DELETE' : 'POST',
      }),
    onSuccess: (_data, activity) => {
      toast({
        title: activity.favorited ? 'Removed from favorites' : 'Saved to favorites',
        variant: 'success',
      });
      refresh();
    },
    onError: (error) =>
      toast({
        title: 'Could not update favorites',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });

  const activities = listQuery.data?.activities ?? [];

  return (
    <div className="animate-fade-up" data-testid="activities-page">
      <div>
        <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
          Community activities
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Things to do together</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
          Group activities, themed rooms and events. Save favorites for later and set a language
          exchange preference if you would like to practise a language.
        </p>
      </div>

      {dailyQuery.isPending ? (
        <LoadingState label="Loading today's activity…" />
      ) : dailyQuery.isError ? (
        <ErrorState
          title="Could not load today's activity"
          onRetry={() => void dailyQuery.refetch()}
        />
      ) : dailyQuery.data ? (
        <Panel className="mt-6 p-5 sm:p-6" data-testid="daily-activity">
          <p className="flex items-center gap-1.5 text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
            <CalendarHeart className="size-3.5" aria-hidden="true" />
            Daily discovery · {dailyQuery.data.date}
          </p>
          <div className="mt-3">
            <ActivityCard
              activity={dailyQuery.data.activity}
              onToggleFavorite={(activity) => favorite.mutate(activity)}
              pending={favorite.isPending}
              testId={`daily-${dailyQuery.data.activity.slug}`}
            />
          </div>
        </Panel>
      ) : null}

      <section className="mt-8" aria-labelledby="activity-list">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="activity-list" className="text-xl text-cream-50">
            All activities
          </h2>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter activities">
            {KINDS.map((option) => (
              <button
                key={option.value || 'all'}
                type="button"
                aria-pressed={kind === option.value}
                onClick={() => setKind(option.value)}
                className={
                  kind === option.value
                    ? 'rounded-full border border-ember-400/60 bg-ember-500/15 px-3 py-1.5 text-xs font-medium text-ember-200'
                    : 'rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-cream-300 hover:border-white/20'
                }
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4">
          {listQuery.isPending ? (
            <LoadingState label="Loading activities…" />
          ) : listQuery.isError ? (
            <ErrorState
              title="Could not load activities"
              onRetry={() => void listQuery.refetch()}
            />
          ) : activities.length === 0 ? (
            <p className="text-sm text-cream-400">No activities in this category right now.</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {activities.map((activity) => (
                <li key={activity.id}>
                  <ActivityCard
                    activity={activity}
                    onToggleFavorite={(item) => favorite.mutate(item)}
                    pending={favorite.isPending}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section id="language-exchange" className="mt-10" aria-labelledby="language-exchange-title">
        <h2 id="language-exchange-title" className="flex items-center gap-2 text-xl text-cream-50">
          <Languages className="size-5 text-tide-300" aria-hidden="true" />
          Language exchange preference
        </h2>
        <p className="mt-1 text-sm text-cream-400">
          Optional. This only records what you would like to practise; it is never shown publicly.
        </p>
        <Panel className="mt-4 max-w-xl p-5" data-testid="language-exchange-form">
          {languageQuery.isPending ? (
            <LoadingState label="Loading language preference…" />
          ) : languageQuery.isError ? (
            <ErrorState
              title="Could not load language preference"
              onRetry={() => void languageQuery.refetch()}
            />
          ) : (
            <LanguageExchangeForm initial={languageQuery.data} />
          )}
        </Panel>
      </section>
    </div>
  );
}
