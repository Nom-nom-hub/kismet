import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, DoorOpen, Search } from 'lucide-react';
import type {
  AdminEventDetail,
  AdminEventListItem,
  AdminRoomDetail,
  AdminRoomListItem,
} from '@kismet/shared';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  LoadingState,
  Panel,
  Select,
  useToast,
} from '@kismet/ui';
import { adminRequest, errorMessage, queryString } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, humanize, shortId, statusTone } from '../lib/format';
import { Link } from '../lib/router';
import { DetailRow, PageHeader, QueryError } from '../components/layout';
import { ReasonDialog } from '../components/dialogs';

const ROOM_STATUSES = ['draft', 'scheduled', 'live', 'ended', 'cancelled', 'archived'];
const EVENT_STATUSES = ['scheduled', 'live', 'ended', 'cancelled'];

export function RoomsPage() {
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [status, setStatus] = useState('');

  const filters = { q: appliedSearch || undefined, status: status || undefined, limit: 100 };
  const roomsQuery = useQuery({
    queryKey: ['admin', 'rooms', 'list', filters],
    queryFn: ({ signal }) =>
      adminRequest<{ rooms: AdminRoomListItem[] }>(`/rooms${queryString(filters)}`, { signal }),
  });

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
  };

  return (
    <>
      <PageHeader
        eyebrow="Oversight"
        title="Rooms"
        description="Read-only room metadata and membership for moderators. Admins can close a running or scheduled room with an audited reason."
      />

      <Panel className="p-4">
        <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Input
            id="room-search"
            label="Search rooms"
            leadingIcon={<Search className="size-4" aria-hidden="true" />}
            placeholder="Room name or description"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            id="room-status-filter"
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Any status</option>
            {ROOM_STATUSES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <div className="flex items-end gap-2 xl:col-span-2">
            <Button type="submit" className="sm:min-w-32">
              Apply filters
            </Button>
            {appliedSearch || status ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setAppliedSearch('');
                  setStatus('');
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Panel>

      <div className="mt-5">
        {roomsQuery.isPending ? (
          <LoadingState label="Loading rooms…" />
        ) : roomsQuery.isError ? (
          <QueryError error={roomsQuery.error} onRetry={() => void roomsQuery.refetch()} />
        ) : roomsQuery.data.rooms.length === 0 ? (
          <EmptyState
            icon={<DoorOpen className="size-5" aria-hidden="true" />}
            title={appliedSearch || status ? 'No rooms match these filters' : 'No rooms yet'}
            description={
              appliedSearch || status
                ? 'Try a different search or status.'
                : 'Rooms created by members will appear here.'
            }
          />
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <caption className="sr-only">Rooms</caption>
                <thead className="border-b border-white/10 bg-white/[0.02] text-2xs tracking-[0.08em] text-cream-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Room
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Visibility
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Members
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Owner / Host
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Scheduled
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Created
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {roomsQuery.data.rooms.map((room) => (
                    <tr key={room.id} className="hover:bg-white/[0.025]">
                      <td className="max-w-sm px-4 py-3">
                        <Link
                          to={`/rooms/${room.id}`}
                          className="font-medium text-cream-50 underline-offset-4 hover:text-ember-300 hover:underline"
                        >
                          {room.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-cream-500">
                          {humanize(room.kind)} · {shortId(room.id)}
                          {room.isLocked ? ' · Locked' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(room.status)}>{humanize(room.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-cream-300">
                        {humanize(room.visibility)}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-cream-200">{room.memberCount}</td>
                      <td className="px-4 py-3 text-xs text-cream-300">
                        {room.ownerUsername ? `@${room.ownerUsername}` : '—'}
                        {room.hostUsername ? (
                          <span className="block text-cream-500">Host @{room.hostUsername}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(room.scheduledStartAt)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(room.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}

export function RoomDetailPage({ roomId }: { roomId: string }) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canWrite = can('oversight:write');
  const [closeOpen, setCloseOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'rooms', 'detail', roomId],
    queryFn: ({ signal }) => adminRequest<AdminRoomDetail>(`/rooms/${roomId}`, { signal }),
  });

  const closeRoom = useMutation({
    mutationFn: (reason: string) =>
      adminRequest<AdminRoomDetail>(`/rooms/${roomId}/close`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: () => {
      toast({
        title: 'Room closed',
        description:
          'The room was ended, scheduled events were cancelled, and the action was audited.',
        variant: 'success',
      });
      setCloseOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'rooms'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'events'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
    },
  });

  if (detailQuery.isPending) return <LoadingState label="Loading room…" className="mt-8" />;
  if (detailQuery.isError) {
    return (
      <>
        <Link to="/rooms" className="text-sm text-cream-400 hover:text-cream-100">
          ← Back to rooms
        </Link>
        <QueryError error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      </>
    );
  }

  const room = detailQuery.data;
  const closed = ['ended', 'cancelled', 'archived'].includes(room.status);

  return (
    <>
      <Link
        to="/rooms"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to rooms
      </Link>

      <PageHeader
        eyebrow={`Room ${shortId(room.id)}`}
        title={room.name}
        description={room.description || 'No room description.'}
        actions={
          <>
            <Badge tone={statusTone(room.status)}>{humanize(room.status)}</Badge>
            {room.isLocked ? <Badge tone="warning">Locked</Badge> : null}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Members ({room.members.length})
            </h2>
            {room.members.length === 0 ? (
              <EmptyState
                className="mt-4"
                title="No members yet"
                description="No one has joined this room."
              />
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <caption className="sr-only">Room members</caption>
                  <thead className="border-b border-white/10 text-2xs tracking-[0.08em] text-cream-500 uppercase">
                    <tr>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Member
                      </th>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Role
                      </th>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Membership
                      </th>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Joined
                      </th>
                      <th scope="col" className="py-2 font-semibold">
                        Left
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {room.members.map((member) => (
                      <tr key={`${member.userId}-${member.role}-${member.joinedAt ?? ''}`}>
                        <td className="py-2.5 pr-4">
                          <Link
                            to={`/users/${member.userId}`}
                            className="text-cream-100 hover:text-ember-300 hover:underline"
                          >
                            {member.displayName ?? member.username}
                          </Link>
                          <span className="block text-xs text-cream-500">@{member.username}</span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <Badge tone={member.role === 'host' ? 'ember' : 'neutral'}>
                            {humanize(member.role)}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-cream-300">
                          {humanize(member.status)}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-cream-400">
                          {formatDateTime(member.joinedAt)}
                        </td>
                        <td className="py-2.5 text-xs text-cream-400">
                          {formatDateTime(member.leftAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-5 xl:col-span-4">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Room details
            </h2>
            <dl className="mt-2">
              <DetailRow label="Owner">
                {room.ownerUsername ? `@${room.ownerUsername}` : '—'}
              </DetailRow>
              <DetailRow label="Host">
                {room.hostUsername ? `@${room.hostUsername}` : '—'}
              </DetailRow>
              <DetailRow label="Visibility">{humanize(room.visibility)}</DetailRow>
              <DetailRow label="Kind">{humanize(room.kind)}</DetailRow>
              <DetailRow label="Join policy">{humanize(room.joinPolicy)}</DetailRow>
              <DetailRow label="Capacity">{room.capacity}</DetailRow>
              <DetailRow label="Category">{room.category ?? '—'}</DetailRow>
              <DetailRow label="Language">{room.language ?? '—'}</DetailRow>
              <DetailRow label="Tags">
                {room.tags.length > 0 ? room.tags.join(', ') : '—'}
              </DetailRow>
              <DetailRow label="Scheduled start">{formatDateTime(room.scheduledStartAt)}</DetailRow>
              <DetailRow label="Started">{formatDateTime(room.startedAt)}</DetailRow>
              <DetailRow label="Ended">{formatDateTime(room.endedAt)}</DetailRow>
              <DetailRow label="Expires">{formatDateTime(room.expiresAt)}</DetailRow>
              <DetailRow label="Created">{formatDateTime(room.createdAt)}</DetailRow>
            </dl>

            <div className="mt-4 border-t border-white/10 pt-4">
              {canWrite ? (
                closed ? (
                  <p className="rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs text-cream-400">
                    This room is closed and cannot be closed again.
                  </p>
                ) : (
                  <Button
                    variant="danger"
                    fullWidth
                    onClick={() => setCloseOpen(true)}
                    leftIcon={<DoorOpen className="size-4" aria-hidden="true" />}
                  >
                    Close room…
                  </Button>
                )
              ) : (
                <p className="rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-cream-500">
                  Closing rooms requires the admin role. Moderators have read-only oversight access.
                </p>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <ReasonDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        title="Close this room"
        description="Closing ends the room immediately, locks it, and cancels its scheduled events. This cannot be undone."
        label="Reason for closing"
        confirmLabel="Close room"
        danger
        loading={closeRoom.isPending}
        error={closeRoom.isError ? errorMessage(closeRoom.error) : null}
        onSubmit={(reason) => closeRoom.mutate(reason)}
      />
    </>
  );
}

export function EventsPage() {
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [status, setStatus] = useState('');

  const filters = { q: appliedSearch || undefined, status: status || undefined, limit: 100 };
  const eventsQuery = useQuery({
    queryKey: ['admin', 'events', 'list', filters],
    queryFn: ({ signal }) =>
      adminRequest<{ events: AdminEventListItem[] }>(`/events${queryString(filters)}`, { signal }),
  });

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
  };

  return (
    <>
      <PageHeader
        eyebrow="Oversight"
        title="Events"
        description="Read-only event metadata and RSVPs for moderators. Admins can cancel an event with an audited reason; attendees with going or interested RSVPs are notified."
      />

      <Panel className="p-4">
        <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Input
            id="event-search"
            label="Search events"
            leadingIcon={<Search className="size-4" aria-hidden="true" />}
            placeholder="Event title or description"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            id="event-status-filter"
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Any status</option>
            {EVENT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <div className="flex items-end gap-2 xl:col-span-2">
            <Button type="submit" className="sm:min-w-32">
              Apply filters
            </Button>
            {appliedSearch || status ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setAppliedSearch('');
                  setStatus('');
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Panel>

      <div className="mt-5">
        {eventsQuery.isPending ? (
          <LoadingState label="Loading events…" />
        ) : eventsQuery.isError ? (
          <QueryError error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
        ) : eventsQuery.data.events.length === 0 ? (
          <EmptyState
            icon={<CalendarDays className="size-5" aria-hidden="true" />}
            title={appliedSearch || status ? 'No events match these filters' : 'No events yet'}
            description={
              appliedSearch || status
                ? 'Try a different search or status.'
                : 'Events created by members will appear here.'
            }
          />
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <caption className="sr-only">Events</caption>
                <thead className="border-b border-white/10 bg-white/[0.02] text-2xs tracking-[0.08em] text-cream-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Event
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Room
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Created by
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Starts
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Ends
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      RSVPs
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {eventsQuery.data.events.map((event) => (
                    <tr key={event.id} className="hover:bg-white/[0.025]">
                      <td className="max-w-sm px-4 py-3">
                        <Link
                          to={`/events/${event.id}`}
                          className="font-medium text-cream-50 underline-offset-4 hover:text-ember-300 hover:underline"
                        >
                          {event.title}
                        </Link>
                        <p className="mt-0.5 text-xs text-cream-500">
                          {humanize(event.visibility)} · {shortId(event.id)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(event.status)}>{humanize(event.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-cream-300">{event.roomName ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-cream-300">
                        {event.createdByUsername ? `@${event.createdByUsername}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(event.startsAt)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(event.endsAt)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-300">
                        {event.goingCount} going · {event.interestedCount} interested
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}

export function EventDetailPage({ eventId }: { eventId: string }) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canWrite = can('oversight:write');
  const [cancelOpen, setCancelOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['admin', 'events', 'detail', eventId],
    queryFn: ({ signal }) => adminRequest<AdminEventDetail>(`/events/${eventId}`, { signal }),
  });

  const cancelEvent = useMutation({
    mutationFn: (reason: string) =>
      adminRequest<AdminEventDetail>(`/events/${eventId}/cancel`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: () => {
      toast({
        title: 'Event cancelled',
        description: 'Attendees with active RSVPs were notified and the action was audited.',
        variant: 'success',
      });
      setCancelOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'events'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
    },
  });

  if (detailQuery.isPending) return <LoadingState label="Loading event…" className="mt-8" />;
  if (detailQuery.isError) {
    return (
      <>
        <Link to="/events" className="text-sm text-cream-400 hover:text-cream-100">
          ← Back to events
        </Link>
        <QueryError error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      </>
    );
  }

  const event = detailQuery.data;

  return (
    <>
      <Link
        to="/events"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to events
      </Link>

      <PageHeader
        eyebrow={`Event ${shortId(event.id)}`}
        title={event.title}
        description={event.description || 'No event description.'}
        actions={
          <>
            <Badge tone={statusTone(event.status)}>{humanize(event.status)}</Badge>
            <Badge>{humanize(event.visibility)}</Badge>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              RSVPs ({event.rsvps.length})
            </h2>
            {event.rsvps.length === 0 ? (
              <EmptyState
                className="mt-4"
                title="No RSVPs yet"
                description="No members have responded to this event."
              />
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <caption className="sr-only">Event RSVPs</caption>
                  <thead className="border-b border-white/10 text-2xs tracking-[0.08em] text-cream-500 uppercase">
                    <tr>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        Member
                      </th>
                      <th scope="col" className="py-2 pr-4 font-semibold">
                        RSVP
                      </th>
                      <th scope="col" className="py-2 font-semibold">
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {event.rsvps.map((rsvp) => (
                      <tr key={rsvp.userId}>
                        <td className="py-2.5 pr-4">
                          <Link
                            to={`/users/${rsvp.userId}`}
                            className="text-cream-100 hover:text-ember-300 hover:underline"
                          >
                            {rsvp.displayName ?? rsvp.username}
                          </Link>
                          <span className="block text-xs text-cream-500">@{rsvp.username}</span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <Badge tone={rsvp.status === 'going' ? 'tide' : 'neutral'}>
                            {humanize(rsvp.status)}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-xs text-cream-400">
                          {formatDateTime(rsvp.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-5 xl:col-span-4">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Event details
            </h2>
            <dl className="mt-2">
              <DetailRow label="Room">
                {event.roomId && event.roomName ? (
                  <Link to={`/rooms/${event.roomId}`} className="text-ember-300 hover:underline">
                    {event.roomName}
                  </Link>
                ) : (
                  '—'
                )}
              </DetailRow>
              <DetailRow label="Created by">
                {event.createdByUsername ? `@${event.createdByUsername}` : '—'}
              </DetailRow>
              <DetailRow label="Starts">{formatDateTime(event.startsAt)}</DetailRow>
              <DetailRow label="Ends">{formatDateTime(event.endsAt)}</DetailRow>
              <DetailRow label="Timezone">{event.timezone}</DetailRow>
              <DetailRow label="Capacity">{event.capacity ?? 'Unlimited'}</DetailRow>
              <DetailRow label="Responses">
                {event.goingCount} going · {event.interestedCount} interested
              </DetailRow>
              <DetailRow label="Created">{formatDateTime(event.createdAt)}</DetailRow>
              {event.status === 'cancelled' ? (
                <>
                  <DetailRow label="Cancelled">{formatDateTime(event.cancelledAt)}</DetailRow>
                  <DetailRow label="Cancelled by">
                    {event.cancelledByUsername ? `@${event.cancelledByUsername}` : '—'}
                  </DetailRow>
                </>
              ) : null}
            </dl>

            <div className="mt-4 border-t border-white/10 pt-4">
              {canWrite ? (
                event.status === 'cancelled' ? (
                  <p className="rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs text-cream-400">
                    This event is already cancelled.
                  </p>
                ) : (
                  <Button
                    variant="danger"
                    fullWidth
                    onClick={() => setCancelOpen(true)}
                    leftIcon={<CalendarDays className="size-4" aria-hidden="true" />}
                  >
                    Cancel event…
                  </Button>
                )
              ) : (
                <p className="rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-cream-500">
                  Cancelling events requires the admin role. Moderators have read-only oversight
                  access.
                </p>
              )}
            </div>
          </Panel>
        </div>
      </div>

      <ReasonDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this event"
        description="Cancelling notifies members with going or interested RSVPs. This cannot be undone."
        label="Reason for cancelling"
        confirmLabel="Cancel event"
        danger
        loading={cancelEvent.isPending}
        error={cancelEvent.isError ? errorMessage(cancelEvent.error) : null}
        onSubmit={(reason) => cancelEvent.mutate(reason)}
      />
    </>
  );
}
