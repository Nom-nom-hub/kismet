import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  Camera,
  Download,
  Mail,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserPlus,
  UserRound,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  DailyPromptResponse,
  EventListResponse,
  RecentlyMetListResponse,
} from '@kismet/shared';
import { formatDateTime } from '../lib/rooms';
import { Avatar, Badge, Button, Panel, PresenceDot, useToast } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { apiRequest, assetUrl, isApiError } from '../lib/api';

function RecentlyMetSection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({
    queryKey: ['recently-met'],
    queryFn: () => apiRequest<RecentlyMetListResponse>('/api/v1/recently-met'),
  });
  const action = useMutation({
    mutationFn: async (input: {
      kind: 'request' | 'invite' | 'block' | 'remove';
      userId: string;
      username?: string;
    }) => {
      if (input.kind === 'request') {
        return apiRequest('/api/v1/friends/requests', {
          method: 'POST',
          body: { username: input.username },
        });
      }
      if (input.kind === 'invite') {
        return apiRequest<{ invited: boolean }>(`/api/v1/recently-met/${input.userId}/invite`, {
          method: 'POST',
        });
      }
      if (input.kind === 'block') {
        return apiRequest('/api/v1/blocks', { method: 'POST', body: { userId: input.userId } });
      }
      return apiRequest(`/api/v1/recently-met/${input.userId}`, { method: 'DELETE' });
    },
    onSuccess: (data, input) => {
      if (input.kind === 'invite') {
        const invited = Boolean((data as { invited?: boolean } | null)?.invited);
        toast({
          title: invited ? 'Reconnect invite sent' : 'Invite not sent',
          description: invited
            ? 'They will see it in their notifications.'
            : 'This member turned off reconnect invites.',
          variant: invited ? 'success' : 'danger',
        });
      } else {
        const labels = {
          request: 'Friend request sent',
          block: 'Member blocked',
          remove: 'Removed from your recently met list',
        } as const;
        toast({ title: labels[input.kind], variant: 'success' });
      }
      void queryClient.invalidateQueries({ queryKey: ['recently-met'] });
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
      void queryClient.invalidateQueries({ queryKey: ['discover-people'] });
    },
    onError: (error) => {
      toast({
        title: 'Action failed',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  return (
    <section className="mt-10" aria-labelledby="recently-met" data-testid="recently-met">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
            From your calls
          </p>
          <h2 id="recently-met" className="mt-2 text-2xl text-cream-50">
            Recently met
          </h2>
        </div>
        {query.data && !query.data.showRecentlyMet ? (
          <Badge tone="neutral">Hidden from other members</Badge>
        ) : null}
      </div>
      {query.isPending ? (
        <p className="mt-4 text-sm text-cream-500">Loading recently met members…</p>
      ) : query.isError ? (
        <p className="mt-4 text-sm text-danger-300">Could not load your recently met list.</p>
      ) : query.data && query.data.items.length === 0 ? (
        <p className="mt-4 text-sm text-cream-400">
          Nobody yet. Accept a matchmaking call and the person you meet will appear here.
        </p>
      ) : (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {query.data?.items.map((item) => (
            <li key={`${item.matchId}-${item.user.id}`}>
              <Panel className="flex h-full flex-col p-4">
                <div className="flex items-start gap-3">
                  <Avatar
                    name={item.user.displayName}
                    src={item.user.avatarUrl ?? undefined}
                    size="sm"
                    presence={item.user.onlineStatus ?? undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/u/${item.user.username}`}
                      className="block truncate font-medium text-cream-50 hover:text-ember-300"
                    >
                      {item.user.displayName}
                    </Link>
                    <p className="flex items-center gap-1.5 text-xs text-cream-400">
                      <PresenceDot status={item.user.onlineStatus ?? 'offline'} />@
                      {item.user.username} · met {new Date(item.metAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {item.friendStatus === 'none' ? (
                    <Button
                      size="sm"
                      leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                      loading={action.isPending}
                      onClick={() =>
                        action.mutate({
                          kind: 'request',
                          userId: item.user.id,
                          username: item.user.username,
                        })
                      }
                    >
                      Add friend
                    </Button>
                  ) : item.friendStatus === 'friends' ? (
                    <Badge tone="tide">Friends</Badge>
                  ) : item.friendStatus === 'pending_out' ? (
                    <Badge tone="neutral">Request sent</Badge>
                  ) : (
                    <Link to="/friends">
                      <Button size="sm" variant="secondary">
                        Respond to request
                      </Button>
                    </Link>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={action.isPending}
                    onClick={() => action.mutate({ kind: 'invite', userId: item.user.id })}
                  >
                    Invite again
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={action.isPending}
                    onClick={() => action.mutate({ kind: 'block', userId: item.user.id })}
                  >
                    Block
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${item.user.displayName} from recently met`}
                    onClick={() => action.mutate({ kind: 'remove', userId: item.user.id })}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-cream-500">
        You can hide your own recently met list in{' '}
        <Link to="/settings/privacy" className="text-ember-400 underline-offset-2 hover:underline">
          privacy settings
        </Link>
        .
      </p>
    </section>
  );
}

function UpcomingEventsSection() {
  const query = useQuery({
    queryKey: ['events', 'home-upcoming'],
    queryFn: () => apiRequest<EventListResponse>('/api/v1/events?scope=upcoming&limit=4'),
  });
  const events = query.data?.events ?? [];
  return (
    <section
      className="mt-10"
      aria-labelledby="home-upcoming-events"
      data-testid="home-upcoming-events"
    >
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">Calendar</p>
          <h2 id="home-upcoming-events" className="mt-2 text-2xl text-cream-50">
            Upcoming events
          </h2>
        </div>
        <Link to="/events" className="text-sm text-ember-400 underline-offset-2 hover:underline">
          All events
        </Link>
      </div>
      {query.isPending ? (
        <p className="mt-4 text-sm text-cream-500">Loading upcoming events…</p>
      ) : events.length === 0 ? (
        <p className="mt-4 text-sm text-cream-400">
          No upcoming events yet.{' '}
          <Link to="/events" className="text-ember-400 underline-offset-2 hover:underline">
            Schedule one
          </Link>{' '}
          in a room.
        </p>
      ) : (
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {events.map((event) => (
            <li key={event.id}>
              <Link
                to={`/events/${event.id}`}
                className="block h-full rounded-lg border border-white/10 bg-ink-850 p-4 transition-colors hover:border-ember-400/40 hover:bg-ink-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-ember-400">
                    {formatDateTime(event.startsAt, event.timezone)}
                  </p>
                  {event.isLive ? <Badge tone="ember">Live now</Badge> : null}
                </div>
                <p className="mt-1 font-medium text-cream-50">{event.title}</p>
                <p className="mt-1 text-xs text-cream-400">
                  {event.room?.name ?? 'Room'} · {event.goingCount} going
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DailyPromptSection() {
  const query = useQuery({
    queryKey: ['prompt-daily'],
    queryFn: () => apiRequest<DailyPromptResponse>('/api/v1/prompts/daily'),
  });
  return (
    <section className="mt-8" aria-labelledby="daily-prompt" data-testid="home-daily-prompt">
      <Panel className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
            Daily discovery prompt
          </p>
          {query.isPending ? (
            <p className="mt-2 text-sm text-cream-500">Loading today&apos;s question…</p>
          ) : query.isError ? (
            <p className="mt-2 text-sm text-danger-300">Could not load today&apos;s prompt.</p>
          ) : (
            <p className="mt-2 text-xl text-cream-50">{query.data?.prompt.text}</p>
          )}
        </div>
        <Link
          to="/prompts"
          className="shrink-0 text-sm text-ember-400 underline-offset-2 hover:underline"
        >
          More icebreakers
        </Link>
      </Panel>
    </section>
  );
}

function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] || displayName;
}

/** Member home inside AppShell. Shows real account state and shortcuts; no invented stats. */
export function Home() {
  const { me } = useAuth();
  if (!me) return null;

  const { user, profile } = me;
  const profileUrl = `/u/${user.username}`;
  const missing: string[] = [];
  if (!profile.avatarUrl) missing.push('a profile photo');
  if (!profile.bio.trim()) missing.push('a short bio');
  if (profile.interests.length === 0) missing.push('at least one interest');
  if (profile.languages.length === 0) missing.push('at least one language');

  const shortcutClass =
    'group flex items-start gap-3 rounded-lg border border-white/10 bg-ink-850 p-4 transition-colors hover:border-white/20 hover:bg-ink-800';

  return (
    <>
      <div className="animate-fade-up">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <Avatar name={profile.displayName} src={assetUrl(profile.avatarUrl)} size="xl" />
            <div className="min-w-0">
              <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                Your Kismet
              </p>
              <h1 className="mt-1 text-3xl text-cream-50 sm:text-4xl">
                Welcome, {firstName(profile.displayName)}
              </h1>
              <p className="mt-1 text-sm text-cream-400">
                @{user.username}
                {profile.city ? ` · ${profile.city}` : ''}
                {profile.countryCode ? `${profile.city ? ', ' : ' · '}${profile.countryCode}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to={profileUrl}>
              <Button
                variant="secondary"
                leftIcon={<UserRound className="size-4" aria-hidden="true" />}
              >
                View my profile
              </Button>
            </Link>
            <Link to="/settings/profile">
              <Button leftIcon={<Camera className="size-4" aria-hidden="true" />}>
                Edit profile
              </Button>
            </Link>
          </div>
        </div>

        <Panel className="mt-6 overflow-hidden p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-ember-400/40 bg-ember-500/15 text-ember-300">
                <Video className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
                  Meet someone new
                </p>
                <h2 className="mt-1 text-2xl text-cream-50">Spontaneous video matching</h2>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-cream-400">
                  Start matching for a live 1:1 video call with another member. Choose filters by
                  interests, language, topic or region, or leave them open to meet anyone.
                </p>
              </div>
            </div>
            <Link to="/match" className="shrink-0" data-testid="home-start-matching">
              <Button leftIcon={<Sparkles className="size-4" aria-hidden="true" />}>
                Start matching
              </Button>
            </Link>
          </div>
        </Panel>

        {!user.emailVerified ? (
          <div className="mt-6 flex flex-col gap-3 rounded-lg border border-warning-500/30 bg-warning-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Mail className="mt-0.5 size-4 shrink-0 text-warning-300" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-warning-200">Verify your email address</p>
                <p className="mt-0.5 text-xs text-cream-300">
                  Confirm {user.email} so you can recover your account and sign in securely.
                </p>
              </div>
            </div>
            <Link to={`/verify-email?email=${encodeURIComponent(user.email)}`}>
              <Button variant="secondary" size="sm">
                Verify email
              </Button>
            </Link>
          </div>
        ) : null}

        <div className="mt-8 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <Panel className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl text-cream-50">Profile check</h2>
              {missing.length === 0 ? (
                <Badge tone="tide">Complete</Badge>
              ) : (
                <Badge tone="warning">
                  {missing.length} {missing.length === 1 ? 'item' : 'items'} left
                </Badge>
              )}
            </div>
            {missing.length === 0 ? (
              <p className="mt-3 text-sm leading-relaxed text-cream-400">
                Your profile is complete. It is visible according to your{' '}
                <Link
                  to="/settings/privacy"
                  className="text-ember-400 underline-offset-2 hover:underline"
                >
                  privacy settings
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="mt-3 text-sm leading-relaxed text-cream-400">
                  A fuller profile helps people find something to talk about. Still missing:
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {missing.map((item) => (
                    <li
                      key={item}
                      className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-300"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/settings/profile">
                <Button
                  variant="secondary"
                  size="sm"
                  rightIcon={<ArrowRight className="size-3.5" aria-hidden="true" />}
                >
                  Edit profile
                </Button>
              </Link>
              <Link to="/settings/privacy">
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ShieldCheck className="size-3.5" aria-hidden="true" />}
                >
                  Privacy settings
                </Button>
              </Link>
            </div>
          </Panel>

          <Panel tone="outline" className="p-5 sm:p-6">
            <h2 className="text-lg text-cream-50">Account at a glance</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Email</dt>
                <dd className="min-w-0 truncate text-cream-200">{user.email}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Email status</dt>
                <dd>
                  {user.emailVerified ? (
                    <Badge tone="tide">Verified</Badge>
                  ) : (
                    <Badge tone="warning">Not verified</Badge>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Visibility</dt>
                <dd className="capitalize text-cream-200">{profile.visibility}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Interests</dt>
                <dd className="text-cream-200">{profile.interests.length}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-cream-400">Languages</dt>
                <dd className="text-cream-200">{profile.languages.length}</dd>
              </div>
            </dl>
          </Panel>
        </div>

        <DailyPromptSection />

        <RecentlyMetSection />

        <UpcomingEventsSection />

        <section className="mt-10" aria-labelledby="community-shortcuts">
          <h2 id="community-shortcuts" className="text-xl text-cream-50">
            Rooms and events
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Link to="/rooms" className={shortcutClass} data-testid="home-rooms-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-iris-300">
                <Users className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Rooms</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Discover public rooms, join or create one
                </span>
              </span>
            </Link>
            <Link to="/events" className={shortcutClass} data-testid="home-events-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                <CalendarClock className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Events</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  RSVP to scheduled room events
                </span>
              </span>
            </Link>
            <Link to="/circles" className={shortcutClass} data-testid="home-circles-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-iris-300">
                <Users className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Circles</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Small groups with private discussions
                </span>
              </span>
            </Link>
            <Link to="/activities" className={shortcutClass} data-testid="home-activities-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-tide-300">
                <Sparkles className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Activities</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Community activities and favorites
                </span>
              </span>
            </Link>
            <Link to="/interests" className={shortcutClass} data-testid="home-interests-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                <Users className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">By interest</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  People, rooms and circles that match
                </span>
              </span>
            </Link>
            <Link to="/reputation" className={shortcutClass} data-testid="home-reputation-link">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-tide-300">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Reputation</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  See what earned your participation points
                </span>
              </span>
            </Link>
          </div>
        </section>

        <section className="mt-10" aria-labelledby="settings-shortcuts">
          <h2 id="settings-shortcuts" className="text-xl text-cream-50">
            Settings
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Link to="/settings/account" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                <UserRound className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Account</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Email, password, security
                </span>
              </span>
            </Link>
            <Link to="/settings/privacy" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-tide-300">
                <ShieldCheck className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Privacy</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Visibility, who can reach you
                </span>
              </span>
            </Link>
            <Link to="/settings/sessions" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-iris-300">
                <Smartphone className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Sessions</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Devices signed in to your account
                </span>
              </span>
            </Link>
            <Link to="/settings/notifications" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                <Sparkles className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Notifications</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  What Kismet notifies you about
                </span>
              </span>
            </Link>
            <Link to="/settings/data" className={shortcutClass}>
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-cream-300">
                <Download className="size-4" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-medium text-cream-100">Your data</span>
                <span className="mt-0.5 block text-xs text-cream-400">
                  Export or delete your account
                </span>
              </span>
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
