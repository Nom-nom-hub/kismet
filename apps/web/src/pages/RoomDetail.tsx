import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  Check,
  Copy,
  Crown,
  Flag,
  Link2,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Radio,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  VolumeX,
} from 'lucide-react';
import type {
  EventListResponse,
  RoomDetail as RoomDetailType,
  RoomInviteDto,
  RoomMemberDto,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Panel,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSocialEvents, useSocialRealtime } from '../lib/social';
import { GroupVideoPanel } from '../components/GroupVideoPanel';
import { RoomChat } from '../components/RoomChat';
import { PromptDeck } from '../components/PromptDeck';
import { SafetyReportDialog } from '../components/SafetyReportDialog';
import {
  defaultEventStartInput,
  formatDateTime,
  joinPolicyLabel,
  localTimezone,
  roleLabel,
  splitTags,
  toIsoFromLocalInput,
  visibilityLabel,
} from '../lib/rooms';

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

function errMessage(error: unknown): string {
  return isApiError(error) ? error.message : error instanceof Error ? error.message : 'Try again.';
}

function EditRoomForm({
  room,
  onDone,
  onCancel,
}: {
  room: RoomDetailType;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const fullAccess = room.myRole === 'host' || room.myRole === 'co_host';
  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [category, setCategory] = useState(room.category ?? '');
  const [language, setLanguage] = useState(room.language ?? '');
  const [tags, setTags] = useState(room.tags.join(', '));
  const [capacity, setCapacity] = useState(String(room.capacity));
  const [visibility, setVisibility] = useState(room.visibility);
  const [joinPolicy, setJoinPolicy] = useState(room.joinPolicy);

  const save = useMutation({
    mutationFn: () =>
      apiRequest<RoomDetailType>(`/api/v1/rooms/${room.id}`, {
        method: 'PATCH',
        body: {
          name: name.trim(),
          description: description.trim(),
          category: category.trim() ? category.trim().toLowerCase() : null,
          language: language.trim() ? language.trim().toLowerCase() : null,
          tags: splitTags(tags),
          capacity: Number(capacity) || room.capacity,
          ...(fullAccess ? { visibility, joinPolicy } : {}),
        },
      }),
    onSuccess: () => {
      toast({ title: 'Room updated', variant: 'success' });
      onDone();
    },
    onError: (error) =>
      toast({ title: 'Room not updated', description: errMessage(error), variant: 'danger' }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <Panel className="mt-6 p-5" data-testid="edit-room-form">
      <h2 className="text-lg text-cream-50">Edit room</h2>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field id="edit-room-name" label="Name" required>
          <Input
            id="edit-room-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            required
          />
        </Field>
        <Field id="edit-room-capacity" label="Capacity">
          <Input
            id="edit-room-capacity"
            type="number"
            min={2}
            max={100}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
          />
        </Field>
        <Field id="edit-room-description" label="Description" className="sm:col-span-2">
          <textarea
            id="edit-room-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={3}
            className="w-full rounded-md border border-white/10 bg-ink-900/80 px-3 py-2.5 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
          />
        </Field>
        <Field id="edit-room-category" label="Category">
          <Input
            id="edit-room-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="books"
          />
        </Field>
        <Field id="edit-room-language" label="Language">
          <Input
            id="edit-room-language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            maxLength={2}
            placeholder="en"
          />
        </Field>
        <Field id="edit-room-tags" label="Tags" className="sm:col-span-2">
          <Input
            id="edit-room-tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="film, weekend"
          />
        </Field>
        {fullAccess ? (
          <>
            <Field id="edit-room-visibility" label="Room type">
              <select
                id="edit-room-visibility"
                value={visibility}
                onChange={(e) => {
                  const next = e.target.value as RoomDetailType['visibility'];
                  setVisibility(next);
                  if (next === 'invite_only') setJoinPolicy('invite_only');
                  else if (next === 'public' && joinPolicy === 'invite_only') setJoinPolicy('open');
                }}
                className={SELECT_CLASS}
              >
                <option value="public">Public</option>
                <option value="private">Private</option>
                <option value="invite_only">Invite only</option>
              </select>
            </Field>
            <Field id="edit-room-policy" label="Join policy">
              <select
                id="edit-room-policy"
                value={joinPolicy}
                onChange={(e) => setJoinPolicy(e.target.value as RoomDetailType['joinPolicy'])}
                className={SELECT_CLASS}
              >
                {(visibility === 'public'
                  ? ['open', 'approval']
                  : visibility === 'invite_only'
                    ? ['invite_only']
                    : ['open', 'approval', 'invite_only']
                ).map((policy) => (
                  <option key={policy} value={policy}>
                    {joinPolicyLabel(policy)}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" loading={save.isPending}>
            Save changes
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function InvitesPanel({ room }: { room: RoomDetailType }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [expiresInHours, setExpiresInHours] = useState('72');
  const [maxUses, setMaxUses] = useState('');
  const [username, setUsername] = useState('');
  const [created, setCreated] = useState<RoomInviteDto | null>(null);

  const invitesQuery = useQuery({
    queryKey: ['room-invites-manage', room.id],
    queryFn: () => apiRequest<{ invites: RoomInviteDto[] }>(`/api/v1/rooms/${room.id}/invites`),
  });

  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ['room-invites-manage', room.id] });

  const createInvite = useMutation({
    mutationFn: (input: { username?: string }) =>
      apiRequest<RoomInviteDto>(`/api/v1/rooms/${room.id}/invites`, {
        method: 'POST',
        body: {
          expiresInHours: Number(expiresInHours) || 72,
          ...(input.username
            ? { username: input.username }
            : maxUses.trim()
              ? { maxUses: Number(maxUses) }
              : {}),
        },
      }),
    onSuccess: (invite, input) => {
      setCreated(invite.kind === 'link' ? invite : null);
      if (input.username) setUsername('');
      refresh();
      toast({
        title: invite.kind === 'link' ? 'Invite link created' : 'Invite sent',
        description:
          invite.kind === 'link'
            ? 'Copy the link and share it. It is shown only once.'
            : `${invite.invitee?.displayName ?? 'Your friend'} will get a notification.`,
        variant: 'success',
      });
    },
    onError: (error) =>
      toast({ title: 'Invite not created', description: errMessage(error), variant: 'danger' }),
  });

  const revoke = useMutation({
    mutationFn: (inviteId: string) =>
      apiRequest(`/api/v1/rooms/${room.id}/invites/${inviteId}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      toast({ title: 'Invite revoked', variant: 'success' });
    },
    onError: (error) =>
      toast({ title: 'Invite not revoked', description: errMessage(error), variant: 'danger' }),
  });

  const copyLink = async () => {
    if (!created?.url) return;
    try {
      await navigator.clipboard.writeText(created.url);
      toast({ title: 'Invite link copied', variant: 'success' });
    } catch {
      toast({
        title: 'Copy failed',
        description: 'Select the link and copy it manually.',
        variant: 'danger',
      });
    }
  };

  const list = invitesQuery.data?.invites ?? [];

  return (
    <Panel className="p-5" data-testid="room-invites-panel">
      <div className="flex items-center gap-2">
        <Link2 className="size-4 text-iris-300" aria-hidden="true" />
        <h2 className="text-lg text-cream-50">Invites</h2>
      </div>
      <p className="mt-1 text-sm text-cream-400">
        Link invites work for anyone with the link until they expire, are revoked or hit the use
        limit. Username invites are for friends only and send a notification.
      </p>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-[0.8fr_0.8fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          createInvite.mutate({});
        }}
      >
        <Field id="invite-expires" label="Expires in hours">
          <Input
            id="invite-expires"
            type="number"
            min={1}
            max={720}
            value={expiresInHours}
            onChange={(event) => setExpiresInHours(event.target.value)}
          />
        </Field>
        <Field id="invite-max-uses" label="Max uses (optional)">
          <Input
            id="invite-max-uses"
            type="number"
            min={1}
            max={100}
            value={maxUses}
            onChange={(event) => setMaxUses(event.target.value)}
            placeholder="Unlimited"
          />
        </Field>
        <div className="flex items-end">
          <Button
            type="submit"
            loading={createInvite.isPending}
            leftIcon={<Link2 className="size-4" aria-hidden="true" />}
            data-testid="room-invite-create-link"
          >
            Create link
          </Button>
        </div>
      </form>
      {created?.url ? (
        <div
          className="mt-3 rounded-lg border border-tide-500/30 bg-tide-500/10 p-3"
          data-testid="invite-link-box"
        >
          <p className="text-xs text-tide-200">
            Invite link · shown once · expires {formatDateTime(created.expiresAt)}
            {created.maxUses ? ` · up to ${created.maxUses} uses` : ''}
          </p>
          <div className="mt-2 flex gap-2">
            <input
              readOnly
              aria-label="Invite link"
              value={created.url ?? ''}
              data-testid="invite-link-output"
              onFocus={(event) => event.currentTarget.select()}
              className="h-9 min-w-0 flex-1 rounded-md border border-white/10 bg-ink-900 px-2.5 text-xs text-cream-100"
            />
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Copy className="size-3.5" aria-hidden="true" />}
              onClick={() => void copyLink()}
            >
              Copy
            </Button>
          </div>
        </div>
      ) : null}
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          if (!username.trim()) return;
          createInvite.mutate({ username: username.trim().toLowerCase() });
        }}
      >
        <Field id="invite-username" label="Invite a friend by username" className="min-w-0 flex-1">
          <Input
            id="invite-username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="noah"
            data-testid="room-invite-username"
          />
        </Field>
        <Button
          type="submit"
          variant="secondary"
          loading={createInvite.isPending}
          disabled={!username.trim()}
          leftIcon={<Mail className="size-4" aria-hidden="true" />}
          data-testid="room-invite-send-username"
        >
          Send invite
        </Button>
      </form>
      {list.length > 0 ? (
        <ul className="mt-4 space-y-2" data-testid="room-invites-list">
          {list.map((invite) => (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-ink-900/60 px-3 py-2 text-sm"
            >
              <span className="min-w-0 text-cream-200">
                {invite.kind === 'link'
                  ? `Link invite${invite.maxUses ? ` · ${invite.useCount}/${invite.maxUses} uses` : ` · ${invite.useCount} uses`}`
                  : `Invite for ${invite.invitee?.displayName ?? 'member'}`}{' '}
                <Badge
                  tone={
                    invite.status === 'pending'
                      ? 'tide'
                      : invite.status === 'revoked' || invite.status === 'expired'
                        ? 'danger'
                        : 'neutral'
                  }
                >
                  {invite.status}
                </Badge>
              </span>
              <span className="flex items-center gap-2 text-xs text-cream-500">
                <span>expires {formatDateTime(invite.expiresAt)}</span>
                {invite.status === 'pending' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={revoke.isPending}
                    onClick={() => revoke.mutate(invite.id)}
                    data-testid="room-invite-revoke"
                  >
                    Revoke
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

function RoomEventsPanel({ room }: { room: RoomDetailType }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const privileged = Boolean(room.myRole && room.myRole !== 'participant');
  const ended = ['ended', 'archived', 'cancelled'].includes(room.status);
  const timezone = localTimezone();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState(defaultEventStartInput());
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [capacity, setCapacity] = useState('');
  const [visibility, setVisibility] = useState('public');

  const eventsQuery = useQuery({
    queryKey: ['room-events', room.id],
    queryFn: () => apiRequest<EventListResponse>(`/api/v1/events?scope=room&roomId=${room.id}`),
  });

  const create = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/events`, {
        method: 'POST',
        body: {
          title: title.trim(),
          description: description.trim(),
          startsAt: toIsoFromLocalInput(startsAt),
          durationMinutes: Number(durationMinutes) || 60,
          timezone,
          ...(capacity.trim() ? { capacity: Number(capacity) } : {}),
          visibility,
          roomId: room.id,
        },
      }),
    onSuccess: () => {
      setTitle('');
      setDescription('');
      toast({
        title: 'Event scheduled',
        description: 'RSVPs can join from the event page.',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['room-events', room.id] });
      void queryClient.invalidateQueries({ queryKey: ['room', room.id] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
    },
    onError: (error) =>
      toast({ title: 'Event not created', description: errMessage(error), variant: 'danger' }),
  });

  const events = eventsQuery.data?.events ?? [];

  return (
    <Panel className="p-5" data-testid="room-events-panel">
      <div className="flex items-center gap-2">
        <CalendarClock className="size-4 text-ember-400" aria-hidden="true" />
        <h2 className="text-lg text-cream-50">Events</h2>
      </div>
      {eventsQuery.isPending ? (
        <p className="mt-3 text-sm text-cream-500">Loading events…</p>
      ) : events.length === 0 ? (
        <p className="mt-2 text-sm text-cream-400">No events scheduled in this room yet.</p>
      ) : (
        <ul className="mt-3 space-y-2" data-testid="room-events-list">
          {events.map((event) => (
            <li key={event.id}>
              <Link
                to={`/events/${event.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-ink-900/60 px-3 py-2 transition-colors hover:border-white/20"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-cream-100">
                    {event.title}
                  </span>
                  <span className="text-xs text-cream-400">
                    {formatDateTime(event.startsAt, event.timezone)} · {event.durationMinutes} min
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  {event.isLive ? <Badge tone="ember">Live</Badge> : null}
                  {event.status === 'cancelled' ? <Badge tone="danger">Cancelled</Badge> : null}
                  <Badge tone="neutral">{event.goingCount} going</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {privileged && !ended ? (
        <form
          className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
          data-testid="room-event-form"
        >
          <Field id="event-title" label="Event title" required className="sm:col-span-2">
            <Input
              id="event-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={100}
              required
              placeholder="Friday watch-along"
              data-testid="event-title"
            />
          </Field>
          <Field id="event-description" label="Description" className="sm:col-span-2">
            <textarea
              id="event-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              maxLength={2000}
              className="w-full rounded-md border border-white/10 bg-ink-900/80 px-3 py-2.5 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
            />
          </Field>
          <Field id="event-start" label="Starts at" hint={`Times use ${timezone}`} required>
            <Input
              id="event-start"
              type="datetime-local"
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              required
              data-testid="event-start"
            />
          </Field>
          <Field id="event-duration" label="Duration (minutes)">
            <Input
              id="event-duration"
              type="number"
              min={15}
              max={720}
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(event.target.value)}
            />
          </Field>
          <Field id="event-capacity" label="Capacity (optional)">
            <Input
              id="event-capacity"
              type="number"
              min={2}
              max={5000}
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              placeholder="Unlimited"
            />
          </Field>
          <Field id="event-visibility" label="Visibility">
            <select
              id="event-visibility"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value)}
              className={SELECT_CLASS}
            >
              <option value="public">Public event</option>
              <option value="community">Room members</option>
              <option value="invite_only">Invite only</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              loading={create.isPending}
              leftIcon={<CalendarClock className="size-4" aria-hidden="true" />}
              data-testid="event-submit"
            >
              Schedule event
            </Button>
          </div>
        </form>
      ) : null}
    </Panel>
  );
}

function MembersPanel({ room }: { room: RoomDetailType }) {
  const { me } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const myRole = room.myRole;
  const privileged = Boolean(myRole && myRole !== 'participant');
  const ended = ['ended', 'archived', 'cancelled'].includes(room.status);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['room', room.id] });
    void queryClient.invalidateQueries({ queryKey: ['rooms'] });
  };

  const action = useMutation({
    mutationFn: async (input: {
      kind:
        | 'approve'
        | 'reject'
        | 'kick'
        | 'ban'
        | 'unban'
        | 'role'
        | 'lock'
        | 'unlock'
        | 'end'
        | 'mute';
      userId?: string;
      requestId?: string;
      role?: 'co_host' | 'moderator' | 'participant';
    }) => {
      const base = `/api/v1/rooms/${room.id}`;
      switch (input.kind) {
        case 'approve':
          return apiRequest(`${base}/join-requests/${input.requestId}/approve`, { method: 'POST' });
        case 'reject':
          return apiRequest(`${base}/join-requests/${input.requestId}/reject`, { method: 'POST' });
        case 'kick':
          return apiRequest(`${base}/members/${input.userId}/kick`, { method: 'POST', body: {} });
        case 'ban':
          return apiRequest(`${base}/members/${input.userId}/ban`, { method: 'POST', body: {} });
        case 'unban':
          return apiRequest(`${base}/bans/${input.userId}`, { method: 'DELETE' });
        case 'role':
          return apiRequest<RoomDetailType>(`${base}/members/${input.userId}/role`, {
            method: 'PATCH',
            body: { role: input.role },
          });
        case 'lock':
        case 'unlock':
          return apiRequest<RoomDetailType>(`${base}/moderation`, {
            method: 'POST',
            body: { action: input.kind },
          });
        case 'mute':
          return apiRequest<RoomDetailType>(`${base}/moderation`, {
            method: 'POST',
            body: { action: 'mute_request', targetUserId: input.userId },
          });
        case 'end':
          return apiRequest<RoomDetailType>(`${base}/moderation`, {
            method: 'POST',
            body: { action: 'end_room' },
          });
      }
    },
    onSuccess: (_data, input) => {
      refresh();
      const labels: Record<string, string> = {
        approve: 'Request approved',
        reject: 'Request rejected',
        kick: 'Member removed',
        ban: 'Member banned',
        unban: 'Member unbanned',
        role: 'Role updated',
        lock: 'Room locked',
        unlock: 'Room unlocked',
        end: 'Room ended',
        mute: 'Mute request sent',
      };
      toast({ title: labels[input.kind] ?? 'Done', variant: 'success' });
    },
    onError: (error) =>
      toast({ title: 'Action failed', description: errMessage(error), variant: 'danger' }),
  });

  const canManageMember = (member: RoomMemberDto): boolean => {
    if (!privileged || ended || member.userId === me?.user.id || member.role === 'host')
      return false;
    if (myRole === 'host') return true;
    if (myRole === 'co_host') return member.role !== 'co_host';
    return member.role === 'participant';
  };

  return (
    <Panel className="p-5" data-testid="room-members-panel">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-tide-300" aria-hidden="true" />
          <h2 className="text-lg text-cream-50">Members</h2>
        </div>
        <span className="text-xs text-cream-500" data-testid="room-capacity-indicator">
          {room.memberCount} / {room.capacity} members
        </span>
      </div>
      <div
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
        aria-hidden="true"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-iris-400 to-ember-400"
          style={{
            width: `${Math.min(100, Math.round((room.memberCount / room.capacity) * 100))}%`,
          }}
        />
      </div>
      <ul className="mt-4 space-y-2" data-testid="room-members">
        {room.members.map((member) => (
          <li
            key={member.userId}
            className="rounded-lg border border-white/10 bg-ink-900/60 px-3 py-2.5"
            data-testid="room-member-row"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Avatar name={member.displayName} src={member.avatarUrl ?? undefined} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-cream-100">
                  {member.displayName}
                  {member.userId === me?.user.id ? ' (you)' : ''}
                </p>
                <p className="text-xs text-cream-400">@{member.username}</p>
              </div>
              <Badge
                tone={
                  member.role === 'host'
                    ? 'ember'
                    : member.role === 'participant'
                      ? 'neutral'
                      : 'iris'
                }
              >
                {roleLabel(member.role)}
              </Badge>
            </div>
            {canManageMember(member) ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {!ended ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={action.isPending}
                      leftIcon={<VolumeX className="size-3.5" aria-hidden="true" />}
                      onClick={() => action.mutate({ kind: 'mute', userId: member.userId })}
                      data-testid={`member-mute-${member.username}`}
                    >
                      Ask to mute
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={action.isPending}
                      leftIcon={<UserMinus className="size-3.5" aria-hidden="true" />}
                      onClick={() => action.mutate({ kind: 'kick', userId: member.userId })}
                      data-testid={`member-kick-${member.username}`}
                    >
                      Remove
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={action.isPending}
                      leftIcon={<Ban className="size-3.5" aria-hidden="true" />}
                      onClick={() => action.mutate({ kind: 'ban', userId: member.userId })}
                      data-testid={`member-ban-${member.username}`}
                    >
                      Ban
                    </Button>
                    {myRole === 'host' && member.role !== 'co_host' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={action.isPending}
                        leftIcon={<Crown className="size-3.5" aria-hidden="true" />}
                        onClick={() =>
                          action.mutate({ kind: 'role', userId: member.userId, role: 'co_host' })
                        }
                        data-testid={`member-promote-${member.username}`}
                      >
                        Make co-host
                      </Button>
                    ) : null}
                    {myRole === 'host' && member.role === 'participant' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={action.isPending}
                        leftIcon={<Shield className="size-3.5" aria-hidden="true" />}
                        onClick={() =>
                          action.mutate({ kind: 'role', userId: member.userId, role: 'moderator' })
                        }
                        data-testid={`member-moderator-${member.username}`}
                      >
                        Make moderator
                      </Button>
                    ) : null}
                    {myRole === 'host' && member.role !== 'participant' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={action.isPending}
                        onClick={() =>
                          action.mutate({
                            kind: 'role',
                            userId: member.userId,
                            role: 'participant',
                          })
                        }
                        data-testid={`member-demote-${member.username}`}
                      >
                        Demote
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {privileged && !ended && room.pendingRequests.length > 0 ? (
        <div className="mt-5" data-testid="room-join-requests">
          <h3 className="text-sm font-medium text-cream-100">Join requests</h3>
          <ul className="mt-2 space-y-2">
            {room.pendingRequests.map((request) => (
              <li
                key={request.id}
                className="rounded-lg border border-warning-500/30 bg-warning-500/5 px-3 py-2.5"
                data-testid="room-join-request"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-cream-100">
                      {request.user?.displayName ?? 'Member'}{' '}
                      <span className="text-xs text-cream-400">@{request.user?.username}</span>
                    </p>
                    {request.message ? (
                      <p className="mt-0.5 text-xs text-cream-400">“{request.message}”</p>
                    ) : null}
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      loading={action.isPending}
                      leftIcon={<Check className="size-3.5" aria-hidden="true" />}
                      onClick={() => action.mutate({ kind: 'approve', requestId: request.id })}
                      data-testid="join-request-approve"
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={action.isPending}
                      onClick={() => action.mutate({ kind: 'reject', requestId: request.id })}
                      data-testid="join-request-reject"
                    >
                      Reject
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {privileged && !ended && room.bannedUserIds.length > 0 ? (
        <div className="mt-5">
          <h3 className="text-sm font-medium text-cream-100">Banned members</h3>
          <ul className="mt-2 space-y-2">
            {room.bannedUserIds.map((userId) => (
              <li
                key={userId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-500/30 bg-danger-500/5 px-3 py-2 text-sm"
              >
                <span className="text-cream-200">User {userId.slice(0, 8)}…</span>
                <span className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={action.isPending}
                    leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                    onClick={() => action.mutate({ kind: 'unban', userId })}
                    data-testid={`unban-${userId}`}
                  >
                    Unban
                  </Button>
                  <Link
                    to="/settings/privacy"
                    className="text-xs text-cream-500 underline-offset-2 hover:underline"
                    aria-label="Manage blocked members"
                  >
                    <Ban className="size-3.5" aria-hidden="true" />
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {privileged && !ended ? (
        <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
          <Button
            size="sm"
            variant="secondary"
            loading={action.isPending}
            leftIcon={<Lock className="size-3.5" aria-hidden="true" />}
            onClick={() => action.mutate({ kind: room.isLocked ? 'unlock' : 'lock' })}
            data-testid="room-lock-toggle"
          >
            {room.isLocked ? 'Unlock room' : 'Lock room'}
          </Button>
          {myRole === 'host' || myRole === 'co_host' ? (
            <Button
              size="sm"
              variant="danger"
              loading={action.isPending}
              leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
              onClick={() => action.mutate({ kind: 'end' })}
              data-testid="room-end"
            >
              End room for all
            </Button>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/** Room page: membership, group video, chat, invites, events and host controls. */
export function RoomDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { me } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { connected, emitAck } = useSocialRealtime();
  const [showEdit, setShowEdit] = useState(false);
  const [requestMessage, setRequestMessage] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  const roomQuery = useQuery({
    queryKey: ['room', id],
    queryFn: () => apiRequest<RoomDetailType>(`/api/v1/rooms/${id}`),
    enabled: Boolean(id),
    retry: false,
  });
  const room = roomQuery.data;

  useEffect(() => {
    if (!connected || !id) return;
    let active = true;
    void emitAck('room:subscribe', { roomId: id }).then((ack) => {
      if (!active) return;
      if (!ack.ok) {
        // The room may have been removed or we lost access; refresh to show the real state.
        void queryClient.invalidateQueries({ queryKey: ['room', id] });
      }
    });
    return () => {
      active = false;
      void emitAck('room:unsubscribe', { roomId: id });
    };
  }, [connected, id, emitAck, queryClient]);

  useSocialEvents((event, payload) => {
    if (!id || !payload || typeof payload !== 'object') return;
    const data = payload as {
      roomId?: string;
      userId?: string;
      reason?: string;
      action?: string;
      targetUserId?: string;
      message?: string;
    };
    if (data.roomId !== id) return;
    if (event === 'room:message:new') return;
    void queryClient.invalidateQueries({ queryKey: ['room', id] });
    if (
      event === 'room:member_joined' ||
      event === 'room:member_left' ||
      event === 'room:updated' ||
      event === 'room:action'
    ) {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
    }
    if (
      event === 'room:member_left' &&
      data.userId === me?.user.id &&
      (data.reason === 'kicked' || data.reason === 'banned')
    ) {
      toast({
        title:
          data.reason === 'banned'
            ? 'You were banned from the room'
            : 'You were removed from the room',
        description: 'The host removed your access.',
        variant: 'danger',
      });
      navigate('/rooms', { replace: true });
      return;
    }
    if (event === 'room:closed') {
      const title =
        data.reason === 'ended'
          ? 'Room closed'
          : data.reason === 'deleted'
            ? 'Room deleted'
            : data.reason === 'expired'
              ? 'Temporary room expired'
              : 'Room closed';
      toast({ title, description: 'This room is no longer open.', variant: 'warning' });
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
      navigate('/rooms', { replace: true });
      return;
    }
    if (
      event === 'room:action' &&
      data.action === 'mute_request' &&
      data.targetUserId === me?.user.id
    ) {
      toast({
        title: 'A host asked you to mute',
        description: data.message ?? 'Turn off your microphone.',
        variant: 'warning',
      });
    }
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['room', id] });
    void queryClient.invalidateQueries({ queryKey: ['rooms'] });
  };

  const join = useMutation({
    mutationFn: () =>
      apiRequest<{ status: string; room: RoomDetailType }>(`/api/v1/rooms/${id}/join`, {
        method: 'POST',
        body: { ...(requestMessage.trim() ? { message: requestMessage.trim() } : {}) },
      }),
    onSuccess: (result) => {
      setRequestMessage('');
      refresh();
      toast({
        title: result.status === 'pending' ? 'Join request sent' : 'You joined the room',
        description:
          result.status === 'pending'
            ? 'A host or moderator will review your request.'
            : 'Room chat and group video are now available.',
        variant: 'success',
      });
    },
    onError: (error) =>
      toast({ title: 'Could not join', description: errMessage(error), variant: 'danger' }),
  });

  const leave = useMutation({
    mutationFn: () => apiRequest(`/api/v1/rooms/${id}/leave`, { method: 'POST' }),
    onSuccess: () => {
      refresh();
      toast({ title: 'You left the room', variant: 'success' });
    },
    onError: (error) =>
      toast({ title: 'Could not leave', description: errMessage(error), variant: 'danger' }),
  });

  const deleteRoom = useMutation({
    mutationFn: () => apiRequest(`/api/v1/rooms/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Room deleted', variant: 'success' });
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
      navigate('/rooms', { replace: true });
    },
    onError: (error) =>
      toast({ title: 'Room not deleted', description: errMessage(error), variant: 'danger' }),
  });

  if (roomQuery.isPending) return <LoadingState label="Loading room…" />;
  if (roomQuery.isError || !room) {
    return (
      <ErrorState
        title="Room not available"
        description={
          isApiError(roomQuery.error)
            ? roomQuery.error.message
            : 'This room does not exist or is private.'
        }
        onRetry={() => void roomQuery.refetch()}
      />
    );
  }

  const ended = ['ended', 'archived', 'cancelled'].includes(room.status);
  const fullAccess = room.myRole === 'host' || room.myRole === 'co_host';
  const isHost = room.myRole === 'host';

  return (
    <div className="animate-fade-up" data-testid="room-detail">
      {room.host ? (
        <SafetyReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          reportedUserId={room.host.id}
          reportedName={room.host.displayName}
          contextType="room"
          contextId={room.id}
        />
      ) : null}
      <Link
        to="/rooms"
        className="inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
      </Link>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
              {room.category ?? 'Room'}
            </p>
            <Badge tone="neutral">{visibilityLabel(room.visibility)}</Badge>
            <Badge tone="neutral">{joinPolicyLabel(room.joinPolicy)}</Badge>
            {room.isLocked ? <Badge tone="warning">Locked</Badge> : null}
            {ended ? <Badge tone="danger">Ended</Badge> : null}
            {room.isTemporary && room.expiresAt ? (
              <Badge tone="warning">Temporary · ends {formatDateTime(room.expiresAt)}</Badge>
            ) : null}
          </div>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">{room.name}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
            {room.description || 'No description yet.'}
          </p>
          <p className="mt-2 text-xs text-cream-500">
            Hosted by {room.host?.displayName ?? 'a member'} · {room.memberCount} / {room.capacity}{' '}
            members
            {room.expiresAt ? ` · closes ${formatDateTime(room.expiresAt)}` : ''}
          </p>
          {room.tags.length > 0 || room.interests.length > 0 ? (
            <p className="mt-1 text-xs text-cream-500">
              {room.tags.length > 0 ? `#${room.tags.join(' #')}` : ''}
              {room.tags.length > 0 && room.interests.length > 0 ? ' · ' : ''}
              {room.interests.length > 0 ? `Interests: ${room.interests.join(', ')}` : ''}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {room.host && room.myRole !== 'host' ? (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Flag className="size-3.5" aria-hidden="true" />}
              onClick={() => setReportOpen(true)}
              data-testid="room-report"
            >
              Report room
            </Button>
          ) : null}
          {fullAccess && !ended ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Pencil className="size-3.5" aria-hidden="true" />}
                onClick={() => setShowEdit((value) => !value)}
                data-testid="room-edit-toggle"
              >
                Edit
              </Button>
              {isHost ? (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={deleteRoom.isPending}
                  leftIcon={<Trash2 className="size-3.5" aria-hidden="true" />}
                  onClick={() => deleteRoom.mutate()}
                  data-testid="room-delete"
                >
                  Delete
                </Button>
              ) : null}
            </>
          ) : null}
          {room.isMember ? (
            room.myRole !== 'host' && !ended ? (
              <Button
                variant="secondary"
                leftIcon={<LogOut className="size-4" aria-hidden="true" />}
                loading={leave.isPending}
                onClick={() => leave.mutate()}
                data-testid="room-leave"
              >
                Leave room
              </Button>
            ) : null
          ) : ended ? (
            <Badge tone="danger">This room has ended</Badge>
          ) : room.hasPendingRequest ? (
            <Badge tone="warning">Join request pending</Badge>
          ) : room.isLocked ? (
            <Badge tone="warning" icon={<Lock className="size-3" aria-hidden="true" />}>
              Room locked
            </Badge>
          ) : room.visibility === 'invite_only' || room.joinPolicy === 'invite_only' ? (
            <Badge tone="neutral">Invite only — ask a host for an invite</Badge>
          ) : (
            <div className="flex flex-col items-stretch gap-2">
              {room.joinPolicy === 'approval' ? (
                <Input
                  aria-label="Message to the host"
                  placeholder="Optional note for the host"
                  value={requestMessage}
                  onChange={(event) => setRequestMessage(event.target.value)}
                  maxLength={300}
                  data-testid="room-join-message"
                />
              ) : null}
              <Button
                leftIcon={<UserPlus className="size-4" aria-hidden="true" />}
                loading={join.isPending}
                onClick={() => join.mutate()}
                data-testid="room-join"
              >
                {room.joinPolicy === 'approval' ? 'Request to join' : 'Join room'}
              </Button>
            </div>
          )}
        </div>
      </div>

      {room.hasPendingRequest && !room.isMember ? (
        <p
          className="mt-4 rounded-md border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-sm text-warning-200"
          data-testid="room-pending-note"
        >
          Your request is waiting for a host or moderator.
        </p>
      ) : null}

      {showEdit && fullAccess ? (
        <EditRoomForm
          room={room}
          onDone={() => {
            setShowEdit(false);
            refresh();
          }}
          onCancel={() => setShowEdit(false)}
        />
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="flex flex-col gap-5">
          <GroupVideoPanel room={room} />
          <PromptDeck deckSlug="room-icebreakers" title="Room icebreakers" />
          <RoomChat room={room} />
          <RoomEventsPanel room={room} />
        </div>
        <div className="flex flex-col gap-5">
          <MembersPanel room={room} />
          {room.myRole && room.myRole !== 'participant' && !ended ? (
            <InvitesPanel room={room} />
          ) : null}
          {!room.isMember && !ended ? (
            <Panel tone="outline" className="p-5">
              <div className="flex items-start gap-3">
                <Radio className="mt-0.5 size-4 text-iris-300" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-medium text-cream-100">How rooms work</h2>
                  <p className="mt-1 text-sm leading-relaxed text-cream-400">
                    Members can use room chat, group video and RSVP to events. Hosts and moderators
                    can approve requests, invite people, lock the room and remove members.
                  </p>
                </div>
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}
