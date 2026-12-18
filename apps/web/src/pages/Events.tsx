import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MapPin, Plus, Search, Users, X } from 'lucide-react';
import type { EventListResponse, EventSummary, RoomListResponse } from '@kismet/shared';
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
  defaultEventStartInput,
  formatDateTime,
  localTimezone,
  toIsoFromLocalInput,
} from '../lib/rooms';

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

function EventCard({ event }: { event: EventSummary }) {
  return (
    <Link
      to={`/events/${event.id}`}
      className="block h-full rounded-xl border border-white/10 bg-ink-850 p-5 shadow-lift transition-colors hover:border-ember-400/40 hover:bg-ink-800"
      data-testid="event-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-[0.08em] text-ember-400 uppercase">
            {formatDateTime(event.startsAt, event.timezone)}
          </p>
          <h3 className="mt-1 text-xl text-cream-50">{event.title}</h3>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {event.isLive ? <Badge tone="ember">Live now</Badge> : null}
          {event.status === 'cancelled' ? <Badge tone="danger">Cancelled</Badge> : null}
          {event.myRsvp ? (
            <Badge
              tone={
                event.myRsvp === 'going'
                  ? 'tide'
                  : event.myRsvp === 'interested'
                    ? 'iris'
                    : 'neutral'
              }
            >
              {event.myRsvp === 'not_going'
                ? 'Declined'
                : event.myRsvp === 'going'
                  ? 'Going'
                  : 'Interested'}
            </Badge>
          ) : null}
        </div>
      </div>
      <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-cream-400">
        {event.description || 'No description yet.'}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-cream-400">
        {event.room ? (
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-3.5" aria-hidden="true" />
            {event.room.name}
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-3.5" aria-hidden="true" />
          {event.goingCount} going
          {event.capacity ? ` · capacity ${event.capacity}` : ''}
        </span>
        <span>{event.durationMinutes} min</span>
      </div>
    </Link>
  );
}

function CreateEventForm({
  onDone,
  onCancel,
}: {
  onDone: (event: EventSummary) => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const timezone = localTimezone();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startsAt, setStartsAt] = useState(defaultEventStartInput());
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [capacity, setCapacity] = useState('');
  const [visibility, setVisibility] = useState('public');
  const [roomMode, setRoomMode] = useState<'new' | 'existing'>('new');
  const [roomId, setRoomId] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomVisibility, setRoomVisibility] = useState('public');
  const [roomCapacity, setRoomCapacity] = useState('12');
  const [error, setError] = useState<string | null>(null);

  const roomsQuery = useQuery({
    queryKey: ['rooms', 'event-form'],
    queryFn: () => apiRequest<RoomListResponse>('/api/v1/rooms?limit=50'),
    enabled: roomMode === 'existing',
  });
  const manageableRooms = (roomsQuery.data?.rooms ?? []).filter(
    (room) => room.myRole && room.myRole !== 'participant',
  );

  const create = useMutation({
    mutationFn: () =>
      apiRequest<EventSummary>('/api/v1/events', {
        method: 'POST',
        body: {
          title: title.trim(),
          description: description.trim(),
          startsAt: toIsoFromLocalInput(startsAt),
          durationMinutes: Number(durationMinutes) || 60,
          timezone,
          ...(capacity.trim() ? { capacity: Number(capacity) } : {}),
          visibility,
          ...(roomMode === 'existing'
            ? { roomId }
            : {
                createRoom: {
                  name: roomName.trim(),
                  description: description.trim(),
                  visibility: roomVisibility,
                  capacity: Number(roomCapacity) || 12,
                },
              }),
        },
      }),
    onSuccess: (event) => {
      toast({
        title: 'Event scheduled',
        description: `${event.title} is on the calendar.`,
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['rooms'] });
      onDone(event);
    },
    onError: (err) => {
      const message = isApiError(err) ? err.message : 'Could not create the event.';
      setError(message);
      toast({ title: 'Event not created', description: message, variant: 'danger' });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!title.trim()) return setError('Give the event a title.');
    if (roomMode === 'existing' && !roomId) return setError('Choose a room for the event.');
    if (roomMode === 'new' && !roomName.trim()) return setError('Give the new room a name.');
    create.mutate();
  };

  return (
    <Panel className="mt-6 p-5 sm:p-6" data-testid="event-form">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl text-cream-50">Schedule an event</h2>
          <p className="mt-1 text-sm text-cream-400">
            Events belong to a room. You can use a room you manage or create a new room for this
            event.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onCancel} aria-label="Close event form">
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field id="event-title" label="Title" required className="sm:col-span-2">
          <Input
            id="event-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={100}
            required
            placeholder="Poetry night"
            data-testid="event-title"
          />
        </Field>
        <Field id="event-description" label="Description" className="sm:col-span-2">
          <textarea
            id="event-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="What happens at this event?"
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
        <Field id="event-visibility" label="Event visibility">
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
        <Field id="event-room-mode" label="Room" className="sm:col-span-2">
          <select
            id="event-room-mode"
            value={roomMode}
            onChange={(event) => setRoomMode(event.target.value as 'new' | 'existing')}
            className={SELECT_CLASS}
            data-testid="event-room-mode"
          >
            <option value="new">Create a new room for this event</option>
            <option value="existing">Use a room I manage</option>
          </select>
        </Field>
        {roomMode === 'new' ? (
          <>
            <Field id="event-room-name" label="Room name" required>
              <Input
                id="event-room-name"
                value={roomName}
                onChange={(event) => setRoomName(event.target.value)}
                maxLength={60}
                required
                placeholder="Poetry stage"
                data-testid="event-room-name"
              />
            </Field>
            <Field id="event-room-visibility" label="Room visibility">
              <select
                id="event-room-visibility"
                value={roomVisibility}
                onChange={(event) => setRoomVisibility(event.target.value)}
                className={SELECT_CLASS}
                data-testid="event-room-visibility"
              >
                <option value="public">Public</option>
                <option value="private">Private</option>
                <option value="invite_only">Invite only</option>
              </select>
            </Field>
            <Field id="event-room-capacity" label="Room capacity">
              <Input
                id="event-room-capacity"
                type="number"
                min={2}
                max={100}
                value={roomCapacity}
                onChange={(event) => setRoomCapacity(event.target.value)}
              />
            </Field>
          </>
        ) : (
          <Field id="event-room" label="Room" required className="sm:col-span-2">
            <select
              id="event-room"
              value={roomId}
              onChange={(event) => setRoomId(event.target.value)}
              className={SELECT_CLASS}
              data-testid="event-room-select"
              required
            >
              <option value="">Choose a room…</option>
              {manageableRooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {error ? (
          <p role="alert" className="text-sm text-danger-300 sm:col-span-2">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" loading={create.isPending} data-testid="event-submit">
            Schedule event
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/** Upcoming events list and scheduling entry point. */
export function Events() {
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [q, setQ] = useState('');

  const params = new URLSearchParams({ scope: 'upcoming', limit: '30' });
  if (q.trim()) params.set('q', q.trim());

  const eventsQuery = useQuery({
    queryKey: ['events', params.toString()],
    queryFn: () => apiRequest<EventListResponse>(`/api/v1/events?${params.toString()}`),
  });

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">Calendar</p>
          <h1 className="mt-1 text-3xl text-cream-50 sm:text-4xl">Events</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-400">
            Scheduled events in Kismet rooms. RSVP going or interested, get a reminder before it
            starts, and join the room when it goes live.
          </p>
        </div>
        <Button
          leftIcon={<Plus className="size-4" aria-hidden="true" />}
          onClick={() => setShowCreate((value) => !value)}
          data-testid="events-create-toggle"
        >
          Schedule event
        </Button>
      </div>

      {showCreate ? (
        <CreateEventForm
          onDone={(event) => navigate(`/events/${event.id}`)}
          onCancel={() => setShowCreate(false)}
        />
      ) : null}

      <div className="mt-6 max-w-md">
        <Input
          aria-label="Search events"
          placeholder="Search events"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          leadingIcon={<Search className="size-4" aria-hidden="true" />}
          data-testid="events-search"
        />
      </div>

      {eventsQuery.isPending ? (
        <LoadingState label="Loading events…" />
      ) : eventsQuery.isError ? (
        <ErrorState
          title="Events could not load"
          description={isApiError(eventsQuery.error) ? eventsQuery.error.message : 'Try again.'}
          onRetry={() => void eventsQuery.refetch()}
        />
      ) : eventsQuery.data.events.length === 0 ? (
        <EmptyState
          title="No upcoming events"
          description="Nothing on the calendar yet. Schedule an event and invite your room."
          action={
            <Button
              leftIcon={<CalendarClock className="size-4" aria-hidden="true" />}
              onClick={() => setShowCreate(true)}
            >
              Schedule event
            </Button>
          }
        />
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2" data-testid="events-list">
          {eventsQuery.data.events.map((event) => (
            <li key={event.id}>
              <EventCard event={event} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
