import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Globe2, Lock, Plus, Search, Users, X, Mail } from 'lucide-react';
import type { IncomingRoomInvite, RoomDetail, RoomListResponse } from '@kismet/shared';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Panel,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import {
  formatDateTime,
  joinPolicyLabel,
  splitTags,
  toIsoFromLocalInput,
  visibilityLabel,
} from '../lib/rooms';

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

interface CreateRoomFormProps {
  onCreated: (room: RoomDetail) => void;
  onCancel: () => void;
}

function CreateRoomForm({ onCreated, onCancel }: CreateRoomFormProps) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('en');
  const [tags, setTags] = useState('');
  const [interests, setInterests] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private' | 'invite_only'>('public');
  const [joinPolicy, setJoinPolicy] = useState<'open' | 'approval' | 'invite_only'>('open');
  const [capacity, setCapacity] = useState('12');
  const [isTemporary, setIsTemporary] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const changeVisibility = (next: 'public' | 'private' | 'invite_only') => {
    setVisibility(next);
    if (next === 'invite_only') setJoinPolicy('invite_only');
    else if (next === 'public' && joinPolicy === 'invite_only') setJoinPolicy('open');
  };

  const create = useMutation({
    mutationFn: () =>
      apiRequest<RoomDetail>('/api/v1/rooms', {
        method: 'POST',
        body: {
          name: name.trim(),
          description: description.trim(),
          ...(category.trim() ? { category: category.trim().toLowerCase() } : {}),
          ...(language.trim() ? { language: language.trim().toLowerCase() } : {}),
          tags: splitTags(tags),
          interests: splitTags(interests),
          visibility,
          joinPolicy: visibility === 'invite_only' ? 'invite_only' : joinPolicy,
          capacity: Number(capacity) || 12,
          isTemporary,
          ...(isTemporary && expiresAt ? { expiresAt: toIsoFromLocalInput(expiresAt) } : {}),
          ...(startsAt ? { scheduledStartAt: toIsoFromLocalInput(startsAt) } : {}),
        },
      }),
    onSuccess: (room) => {
      toast({ title: 'Room created', description: `${room.name} is ready.`, variant: 'success' });
      onCreated(room);
    },
    onError: (err) => {
      const message = isApiError(err) ? err.message : 'Could not create the room.';
      setError(message);
      toast({ title: 'Room not created', description: message, variant: 'danger' });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Give the room a name.');
      return;
    }
    create.mutate();
  };

  const policyOptions: Array<'open' | 'approval' | 'invite_only'> =
    visibility === 'public'
      ? ['open', 'approval']
      : visibility === 'invite_only'
        ? ['invite_only']
        : ['open', 'approval', 'invite_only'];

  return (
    <Panel className="mt-6 p-5 sm:p-6" data-testid="create-room-form">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl text-cream-50">Create a room</h2>
          <p className="mt-1 text-sm text-cream-400">
            Public rooms appear in discovery. Private and invite-only rooms stay hidden.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onCancel} aria-label="Close create room form">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field id="room-name" label="Name" required className="sm:col-span-2">
          <Input
            id="room-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            placeholder="Sunday film club"
            data-testid="room-name"
            required
          />
        </Field>
        <Field id="room-description" label="Description" className="sm:col-span-2">
          <textarea
            id="room-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="What is this room for?"
            data-testid="room-description"
            className="w-full rounded-md border border-white/10 bg-ink-900/80 px-3 py-2.5 text-sm text-cream-50 placeholder:text-cream-600 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
          />
        </Field>
        <Field id="room-category" label="Category">
          <Input
            id="room-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="books, music, games…"
            data-testid="room-category"
          />
        </Field>
        <Field id="room-language" label="Language" hint="Two-letter code, e.g. en, pt, ja">
          <Input
            id="room-language"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
            maxLength={2}
            placeholder="en"
            data-testid="room-language"
          />
        </Field>
        <Field id="room-tags" label="Tags" hint="Comma separated, up to 8">
          <Input
            id="room-tags"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="film, weekend"
            data-testid="room-tags"
          />
        </Field>
        <Field id="room-interests" label="Interests" hint="Comma separated interest slugs">
          <Input
            id="room-interests"
            value={interests}
            onChange={(event) => setInterests(event.target.value)}
            placeholder="photography, coffee"
            data-testid="room-interests"
          />
        </Field>
        <Field id="room-visibility" label="Room type">
          <select
            id="room-visibility"
            value={visibility}
            onChange={(event) =>
              changeVisibility(event.target.value as 'public' | 'private' | 'invite_only')
            }
            data-testid="room-visibility"
            className={SELECT_CLASS}
          >
            <option value="public">Public — listed in discovery</option>
            <option value="private">Private — members only, hidden</option>
            <option value="invite_only">Invite-only — hidden, invite required</option>
          </select>
        </Field>
        <Field id="room-join-policy" label="Join policy">
          <select
            id="room-join-policy"
            value={joinPolicy}
            onChange={(event) =>
              setJoinPolicy(event.target.value as 'open' | 'approval' | 'invite_only')
            }
            data-testid="room-join-policy"
            className={SELECT_CLASS}
          >
            {policyOptions.map((policy) => (
              <option key={policy} value={policy}>
                {joinPolicyLabel(policy)}
              </option>
            ))}
          </select>
        </Field>
        <Field id="room-capacity" label="Capacity" hint="Between 2 and 100 members">
          <Input
            id="room-capacity"
            type="number"
            min={2}
            max={100}
            value={capacity}
            onChange={(event) => setCapacity(event.target.value)}
            data-testid="room-capacity"
          />
        </Field>
        <Field id="room-start" label="Scheduled start (optional)" hint="For scheduled group rooms">
          <Input
            id="room-start"
            type="datetime-local"
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
            data-testid="room-start"
          />
        </Field>
        <div className="sm:col-span-2">
          <label className="inline-flex items-center gap-2 text-sm text-cream-200">
            <input
              type="checkbox"
              checked={isTemporary}
              onChange={(event) => setIsTemporary(event.target.checked)}
              data-testid="room-temporary"
              className="size-4 rounded border-white/20 bg-ink-900 accent-ember-500"
            />
            Temporary room — closes automatically at the expiry time
          </label>
        </div>
        {isTemporary ? (
          <Field id="room-expires" label="Expires at" required>
            <Input
              id="room-expires"
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              data-testid="room-expires-at"
              required
            />
          </Field>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-danger-300 sm:col-span-2">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" loading={create.isPending} data-testid="room-submit">
            Create room
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** Room discovery with filters, upcoming events and incoming invites. */
export function Rooms() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [language, setLanguage] = useState('');

  const params = new URLSearchParams({ limit: '30' });
  if (q.trim()) params.set('q', q.trim());
  if (category) params.set('category', category);
  if (tag.trim()) params.set('tag', tag.trim().toLowerCase());
  if (language.trim()) params.set('language', language.trim().toLowerCase());

  const roomsQuery = useQuery({
    queryKey: ['rooms', params.toString()],
    queryFn: () => apiRequest<RoomListResponse>(`/api/v1/rooms?${params.toString()}`),
  });

  const invitesQuery = useQuery({
    queryKey: ['room-invites'],
    queryFn: () => apiRequest<{ invites: IncomingRoomInvite[] }>('/api/v1/rooms/invites'),
  });

  const inviteAction = useMutation({
    mutationFn: async (input: { id: string; accept: boolean }) => {
      if (input.accept) {
        return apiRequest<{ status: string; room: RoomDetail }>(
          `/api/v1/rooms/invites/${input.id}/accept`,
          { method: 'POST' },
        );
      }
      return apiRequest(`/api/v1/rooms/invites/${input.id}/decline`, { method: 'POST' });
    },
    onSuccess: (data, input) => {
      if (input.accept && data && typeof data === 'object' && 'room' in data) {
        const result = data as { status: string; room: RoomDetail };
        toast({
          title: result.status === 'already_member' ? 'Already a member' : 'Invite accepted',
          variant: 'success',
        });
        void queryClient.invalidateQueries({ queryKey: ['room-invites'] });
        navigate(`/rooms/${result.room.id}`);
        return;
      }
      toast({ title: 'Invite declined', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['room-invites'] });
    },
    onError: (error) => {
      toast({
        title: 'Could not use the invite',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const resetFilters = () => {
    setQ('');
    setCategory('');
    setTag('');
    setLanguage('');
  };

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
            Communities
          </p>
          <h1 className="mt-1 text-3xl text-cream-50 sm:text-4xl">Rooms</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
            Small group rooms with a reason to be there. Join a public room, bring your group
            together, and schedule events with room chat and group video.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/events">
            <Button
              variant="secondary"
              leftIcon={<CalendarClock className="size-4" aria-hidden="true" />}
            >
              Events
            </Button>
          </Link>
          <Button
            leftIcon={<Plus className="size-4" aria-hidden="true" />}
            onClick={() => setShowCreate((value) => !value)}
            data-testid="rooms-create-toggle"
          >
            Create room
          </Button>
        </div>
      </div>

      {showCreate ? (
        <CreateRoomForm
          onCreated={(room) => navigate(`/rooms/${room.id}`)}
          onCancel={() => setShowCreate(false)}
        />
      ) : null}

      {invitesQuery.data && invitesQuery.data.invites.length > 0 ? (
        <section className="mt-8" aria-labelledby="room-invites-heading" data-testid="room-invites">
          <h2 id="room-invites-heading" className="text-lg text-cream-50">
            Invites for you
          </h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {invitesQuery.data.invites.map((invite) => (
              <li key={invite.id}>
                <Panel className="p-4" data-testid={`room-invite-${invite.id}`}>
                  <div className="flex items-start gap-3">
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-ember-500/30 bg-ember-500/10 text-ember-300">
                      <Mail className="size-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-cream-50">{invite.room.name}</p>
                      <p className="mt-0.5 text-xs text-cream-400">
                        {invite.inviter
                          ? `${invite.inviter.displayName} invited you`
                          : 'You were invited'}{' '}
                        · {visibilityLabel(invite.room.visibility)} · {invite.room.memberCount}/
                        {invite.room.capacity} members
                      </p>
                      <p className="mt-0.5 text-xs text-cream-500">
                        Expires {formatDateTime(invite.expiresAt)}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      loading={inviteAction.isPending}
                      onClick={() => inviteAction.mutate({ id: invite.id, accept: true })}
                      data-testid={`room-invite-accept-${invite.id}`}
                    >
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={inviteAction.isPending}
                      onClick={() => inviteAction.mutate({ id: invite.id, accept: false })}
                    >
                      Decline
                    </Button>
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-8" aria-label="Room filters">
        <Panel className="p-4">
          <div className="grid gap-3 sm:grid-cols-[1.5fr_1fr_1fr_0.8fr_auto]">
            <Input
              aria-label="Search rooms"
              placeholder="Search rooms"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              leadingIcon={<Search className="size-4" aria-hidden="true" />}
              data-testid="rooms-search"
            />
            <select
              aria-label="Category"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={SELECT_CLASS}
              data-testid="rooms-filter-category"
            >
              <option value="">All categories</option>
              {(roomsQuery.data?.categories ?? []).map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <Input
              aria-label="Tag"
              placeholder="Tag"
              value={tag}
              onChange={(event) => setTag(event.target.value)}
            />
            <Input
              aria-label="Language"
              placeholder="Lang"
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              maxLength={8}
            />
            <Button
              variant="ghost"
              onClick={resetFilters}
              disabled={!q && !category && !tag && !language}
            >
              Clear
            </Button>
          </div>
        </Panel>
      </section>

      {roomsQuery.isPending ? (
        <LoadingState label="Loading rooms…" />
      ) : roomsQuery.isError ? (
        <ErrorState
          title="Rooms could not load"
          description={isApiError(roomsQuery.error) ? roomsQuery.error.message : 'Try again.'}
          onRetry={() => void roomsQuery.refetch()}
        />
      ) : (
        <>
          {roomsQuery.data.upcomingEvents.length > 0 ? (
            <section
              className="mt-8"
              aria-labelledby="upcoming-events-heading"
              data-testid="rooms-upcoming-events"
            >
              <div className="flex items-end justify-between gap-3">
                <h2 id="upcoming-events-heading" className="text-lg text-cream-50">
                  Upcoming events
                </h2>
                <Link
                  to="/events"
                  className="text-xs text-ember-400 underline-offset-2 hover:underline"
                >
                  All events
                </Link>
              </div>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {roomsQuery.data.upcomingEvents.slice(0, 3).map((event) => (
                  <li key={event.id}>
                    <Link
                      to={`/events/${event.id}`}
                      className="block rounded-lg border border-white/10 bg-ink-850 p-4 transition-colors hover:border-white/20 hover:bg-ink-800"
                    >
                      <p className="text-xs text-ember-400">
                        {formatDateTime(event.startsAt, event.timezone)}
                      </p>
                      <p className="mt-1 font-medium text-cream-50">{event.title}</p>
                      <p className="mt-1 text-xs text-cream-400">
                        {event.room?.name ?? 'Room'} · {event.goingCount} going
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="mt-8" aria-labelledby="rooms-list-heading">
            <div className="flex items-end justify-between gap-3">
              <h2 id="rooms-list-heading" className="text-lg text-cream-50">
                Public rooms
              </h2>
              <span className="text-xs text-cream-500">
                {roomsQuery.data.rooms.length}{' '}
                {roomsQuery.data.rooms.length === 1 ? 'room' : 'rooms'}
              </span>
            </div>
            {roomsQuery.data.rooms.length === 0 ? (
              <EmptyState
                title="No rooms match"
                description="Try a different search or filter, or create a new public room for your topic."
                action={
                  <Button
                    leftIcon={<Plus className="size-4" aria-hidden="true" />}
                    onClick={() => setShowCreate(true)}
                  >
                    Create room
                  </Button>
                }
              />
            ) : (
              <ul className="mt-4 grid gap-4 sm:grid-cols-2" data-testid="rooms-list">
                {roomsQuery.data.rooms.map((room) => (
                  <li key={room.id}>
                    <Link
                      to={`/rooms/${room.id}`}
                      className="block h-full rounded-xl border border-white/10 bg-ink-850 p-5 shadow-lift transition-colors hover:border-ember-400/40 hover:bg-ink-800"
                      data-testid="room-card"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-medium tracking-[0.08em] text-iris-300 uppercase">
                            {room.category ?? 'Room'}
                          </p>
                          <h3 className="mt-1 truncate text-xl text-cream-50">{room.name}</h3>
                        </div>
                        <Badge tone={room.isMember ? 'tide' : 'neutral'}>
                          {room.isMember ? 'Joined' : joinPolicyLabel(room.joinPolicy)}
                        </Badge>
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-cream-400">
                        {room.description || 'No description yet.'}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Badge
                          tone="neutral"
                          icon={<Globe2 className="size-3" aria-hidden="true" />}
                        >
                          {visibilityLabel(room.visibility)}
                        </Badge>
                        <Badge
                          tone="neutral"
                          icon={<Users className="size-3" aria-hidden="true" />}
                        >
                          {room.memberCount} / {room.capacity}
                        </Badge>
                        {room.language ? (
                          <Badge tone="neutral">{room.language.toUpperCase()}</Badge>
                        ) : null}
                        {room.isLocked ? (
                          <Badge
                            tone="warning"
                            icon={<Lock className="size-3" aria-hidden="true" />}
                          >
                            Locked
                          </Badge>
                        ) : null}
                        {room.isTemporary && room.expiresAt ? (
                          <Badge tone="warning">Ends {formatDateTime(room.expiresAt)}</Badge>
                        ) : null}
                      </div>
                      {room.tags.length > 0 ? (
                        <p className="mt-3 truncate text-xs text-cream-500">
                          #{room.tags.join(' #')}
                        </p>
                      ) : null}
                      {room.upcomingEvent ? (
                        <p className="mt-3 flex items-center gap-1.5 text-xs text-ember-300">
                          <CalendarClock className="size-3.5" aria-hidden="true" />
                          {room.upcomingEvent.title} ·{' '}
                          {formatDateTime(room.upcomingEvent.startsAt, room.upcomingEvent.timezone)}
                        </p>
                      ) : null}
                      {room.hasPendingRequest ? (
                        <p className="mt-3 text-xs text-warning-300">
                          Join request pending approval
                        </p>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
