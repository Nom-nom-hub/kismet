import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Globe2, MessageSquare, Search, ShieldBan, UserPlus, Users } from 'lucide-react';
import type {
  ConversationSummary,
  DiscoveryMetaResponse,
  DiscoveryPeopleResponse,
  FriendSuggestion,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Panel,
  PresenceDot,
  Select,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { SafetyReportDialog } from '../components/SafetyReportDialog';

const LANGUAGES: Array<[string, string]> = [
  ['en', 'English'],
  ['pt', 'Portuguese'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['zh', 'Chinese'],
  ['nl', 'Dutch'],
];

const chipClass = (active: boolean) =>
  `inline-flex h-8 items-center rounded-full border px-3 text-xs whitespace-nowrap transition-colors ${
    active
      ? 'border-ember-500/60 bg-ember-500/15 text-ember-200'
      : 'border-white/10 bg-ink-900/60 text-cream-300 hover:border-white/20 hover:text-cream-100'
  }`;

/** People discovery: search and filters that only ever show public/member-safe fields. */
export function Discover() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [q, setQ] = useState('');
  const [interest, setInterest] = useState('');
  const [language, setLanguage] = useState('');
  const [country, setCountry] = useState('');
  const [timezone, setTimezone] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    id: string;
    displayName: string;
    username: string;
  } | null>(null);

  const metaQuery = useQuery({
    queryKey: ['discover-meta'],
    queryFn: () => apiRequest<DiscoveryMetaResponse>('/api/v1/discover/meta'),
  });

  const params = useMemo(() => {
    const search = new URLSearchParams();
    if (q.trim()) search.set('q', q.trim());
    if (interest) search.set('interest', interest);
    if (language) search.set('language', language);
    if (country.trim().length === 2) search.set('country', country.trim().toUpperCase());
    if (timezone.trim()) search.set('timezone', timezone.trim());
    if (onlineOnly) search.set('online', 'true');
    if (cursor) search.set('cursor', cursor);
    search.set('limit', '12');
    return search.toString();
  }, [q, interest, language, country, timezone, onlineOnly, cursor]);

  const peopleQuery = useQuery({
    queryKey: ['discover-people', params],
    queryFn: () => apiRequest<DiscoveryPeopleResponse>(`/api/v1/discover/people?${params}`),
    placeholderData: (previous) => previous,
  });

  const requestMutation = useMutation({
    mutationFn: (username: string) =>
      apiRequest('/api/v1/friends/requests', { method: 'POST', body: { username } }),
    onSuccess: () => {
      toast({ title: 'Friend request sent', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['discover-people'] });
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
    },
    onError: (error) => {
      toast({
        title: 'Could not send request',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const messageMutation = useMutation({
    mutationFn: (username: string) =>
      apiRequest<ConversationSummary>('/api/v1/conversations', {
        method: 'POST',
        body: { username },
      }),
    onSuccess: (conversation) => {
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      navigate(`/messages?c=${conversation.id}`);
    },
    onError: (error) => {
      toast({
        title: 'Could not open conversation',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const blockMutation = useMutation({
    mutationFn: (userId: string) =>
      apiRequest('/api/v1/blocks', { method: 'POST', body: { userId } }),
    onSuccess: () => {
      toast({
        title: 'Member blocked',
        description: 'They can no longer match, call, message or invite you.',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['discover-people'] });
      void queryClient.invalidateQueries({ queryKey: ['blocks'] });
      void queryClient.invalidateQueries({ queryKey: ['safety-overview'] });
    },
    onError: (error) => {
      toast({
        title: 'Could not block member',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const flatInterests = useMemo(
    () => (metaQuery.data?.categories ?? []).flatMap((category) => category.interests),
    [metaQuery.data],
  );

  const resetPage = () => setCursor(null);

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
            Find your people
          </p>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Discover</h1>
          <p className="mt-2 max-w-2xl text-sm text-cream-400">
            Search members by name, interests, language, country or timezone. People who hid
            themselves from discovery, blocked you or limited their profile do not appear here.
          </p>
        </div>
        {metaQuery.data ? (
          <div className="flex shrink-0 gap-2 text-xs text-cream-400">
            <Badge tone="neutral">
              <Users className="size-3.5" aria-hidden="true" />
              {metaQuery.data.stats.members} discoverable
            </Badge>
            <Badge tone="tide">
              <PresenceDot status="online" />
              {metaQuery.data.stats.online} online
            </Badge>
          </div>
        ) : null}
      </div>

      <Panel className="mt-6 p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            id="discover-search"
            label="Search"
            placeholder="Username or display name"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              resetPage();
            }}
            leadingIcon={<Search className="size-4" aria-hidden="true" />}
            data-testid="discover-search"
          />
          <Select
            id="discover-language"
            label="Language"
            value={language}
            onChange={(event) => {
              setLanguage(event.target.value);
              resetPage();
            }}
          >
            <option value="">Any language</option>
            {LANGUAGES.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </Select>
          <Input
            id="discover-country"
            label="Country code"
            placeholder="For example PT"
            maxLength={2}
            value={country}
            onChange={(event) => {
              setCountry(event.target.value.toUpperCase());
              resetPage();
            }}
          />
          <Input
            id="discover-timezone"
            label="Timezone"
            placeholder="For example Europe/Lisbon"
            value={timezone}
            onChange={(event) => {
              setTimezone(event.target.value);
              resetPage();
            }}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={chipClass(interest === '')}
            onClick={() => {
              setInterest('');
              resetPage();
            }}
          >
            All interests
          </button>
          {flatInterests.map((item) => (
            <button
              key={item.id}
              type="button"
              className={chipClass(interest === item.slug)}
              onClick={() => {
                setInterest(interest === item.slug ? '' : item.slug);
                resetPage();
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm text-cream-300">
          <input
            type="checkbox"
            className="size-4 accent-ember-500"
            checked={onlineOnly}
            onChange={(event) => {
              setOnlineOnly(event.target.checked);
              resetPage();
            }}
          />
          Online now
        </label>
      </Panel>

      {metaQuery.data?.trending.length ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-cream-500">
          <span className="font-medium text-cream-400">Trending interests:</span>
          {metaQuery.data.trending.map((item) => (
            <button
              key={item.id}
              type="button"
              className="rounded-full border border-white/10 px-2.5 py-1 hover:border-white/20 hover:text-cream-200"
              onClick={() => {
                setInterest(item.slug);
                resetPage();
              }}
            >
              {item.name} · {item.memberCount}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-5">
        {peopleQuery.isPending ? (
          <LoadingState label="Searching members…" />
        ) : peopleQuery.isError ? (
          <ErrorState
            title="We could not load members"
            description="Check your connection and try again."
            onRetry={() => void peopleQuery.refetch()}
          />
        ) : peopleQuery.data.people.length === 0 ? (
          <EmptyState
            icon={<Globe2 className="size-5" aria-hidden="true" />}
            title="No members match these filters"
            description="Try a shorter search or clear a filter."
          />
        ) : (
          <>
            <ul className="grid gap-4 md:grid-cols-2" data-testid="discover-people">
              {peopleQuery.data.people.map((person) => (
                <li key={person.id}>
                  <Panel
                    className="flex h-full flex-col p-5"
                    data-testid={`discover-card-${person.username}`}
                  >
                    <div className="flex items-start gap-3">
                      <Avatar
                        name={person.displayName}
                        src={person.avatarUrl ?? undefined}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/u/${person.username}`}
                            className="truncate font-medium text-cream-50 hover:text-ember-300"
                          >
                            {person.displayName}
                          </Link>
                          {person.onlineStatus ? (
                            <Badge tone={person.onlineStatus === 'online' ? 'tide' : 'neutral'}>
                              <PresenceDot status={person.onlineStatus} />
                              {person.onlineStatus === 'online' ? 'Online' : 'Offline'}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-sm text-cream-400">@{person.username}</p>
                        {person.countryCode || person.timezone ? (
                          <p className="mt-1 text-xs text-cream-500">
                            {[person.countryCode, person.timezone].filter(Boolean).join(' · ')}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    {person.bio ? (
                      <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-cream-300">
                        {person.bio}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {person.interests.slice(0, 4).map((item) => (
                        <Badge key={item.id} tone="ember">
                          {item.name}
                        </Badge>
                      ))}
                      {person.languages.slice(0, 3).map((code) => (
                        <span
                          key={code}
                          className="rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-cream-400 uppercase"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                    {person.mutualFriends > 0 ? (
                      <p className="mt-3 text-xs text-cream-400">
                        {person.mutualFriends}{' '}
                        {person.mutualFriends === 1 ? 'mutual friend' : 'mutual friends'}
                      </p>
                    ) : null}
                    <div className="mt-4 flex flex-wrap gap-2 pt-1">
                      <Link to={`/u/${person.username}`}>
                        <Button variant="secondary" size="sm">
                          View profile
                        </Button>
                      </Link>
                      {person.friendStatus === 'friends' ? (
                        <Button
                          size="sm"
                          leftIcon={<MessageSquare className="size-3.5" aria-hidden="true" />}
                          loading={messageMutation.isPending}
                          onClick={() => messageMutation.mutate(person.username)}
                        >
                          Message
                        </Button>
                      ) : person.friendStatus === 'none' ? (
                        <Button
                          size="sm"
                          leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                          loading={requestMutation.isPending}
                          onClick={() => requestMutation.mutate(person.username)}
                        >
                          Add friend
                        </Button>
                      ) : person.friendStatus === 'pending_in' ? (
                        <Link to="/friends">
                          <Button size="sm" variant="secondary">
                            Respond to request
                          </Button>
                        </Link>
                      ) : (
                        <Badge tone="neutral">Request sent</Badge>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Flag className="size-3.5" aria-hidden="true" />}
                        onClick={() =>
                          setReportTarget({
                            id: person.id,
                            displayName: person.displayName,
                            username: person.username,
                          })
                        }
                        data-testid={`discover-report-${person.username}`}
                      >
                        Report
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={blockMutation.isPending}
                        leftIcon={<ShieldBan className="size-3.5" aria-hidden="true" />}
                        onClick={() => blockMutation.mutate(person.id)}
                        data-testid={`discover-block-${person.username}`}
                      >
                        Block
                      </Button>
                    </div>
                  </Panel>
                </li>
              ))}
            </ul>
            {peopleQuery.data.nextCursor ? (
              <div className="mt-6 flex justify-center">
                <Button
                  variant="secondary"
                  onClick={() => setCursor(peopleQuery.data.nextCursor)}
                  data-testid="discover-load-more"
                >
                  Load more members
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      {reportTarget ? (
        <SafetyReportDialog
          open={Boolean(reportTarget)}
          onOpenChange={(open) => {
            if (!open) setReportTarget(null);
          }}
          reportedUserId={reportTarget.id}
          reportedName={reportTarget.displayName}
          contextType="profile"
          contextId={reportTarget.id}
        />
      ) : null}
    </div>
  );
}

export type { FriendSuggestion };
