import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, Clock, Flag, MapPin, Radio, Users, XCircle } from 'lucide-react';
import type { EventSummary } from '@kismet/shared';
import { Badge, Button, ErrorState, LoadingState, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { formatDateTime, rsvpLabel } from '../lib/rooms';
import { SafetyReportDialog } from '../components/SafetyReportDialog';

/** Event page with details, RSVP controls, live join link and host cancellation. */
export function EventDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const eventQuery = useQuery({
    queryKey: ['event', id],
    queryFn: () => apiRequest<EventSummary>(`/api/v1/events/${id}`),
    enabled: Boolean(id),
    retry: false,
  });
  const event = eventQuery.data;
  const [now, setNow] = useState<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    const initial = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['event', id] });
    void queryClient.invalidateQueries({ queryKey: ['events'] });
    void queryClient.invalidateQueries({ queryKey: ['room', event?.roomId] });
  };

  const rsvp = useMutation({
    mutationFn: (status: 'going' | 'interested' | 'not_going') =>
      apiRequest<EventSummary>(`/api/v1/events/${id}/rsvp`, { method: 'POST', body: { status } }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['event', id], updated);
      invalidate();
      toast({
        title: `RSVP saved: ${rsvpLabel(updated.myRsvp)}`,
        description: updated.myRsvp === 'going' ? 'You are on the going list.' : undefined,
        variant: 'success',
      });
    },
    onError: (error) => {
      toast({
        title: 'RSVP not saved',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const cancel = useMutation({
    mutationFn: () => apiRequest<EventSummary>(`/api/v1/events/${id}/cancel`, { method: 'POST' }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['event', id], updated);
      invalidate();
      toast({
        title: 'Event cancelled',
        description: 'Everyone with an RSVP was notified.',
        variant: 'success',
      });
    },
    onError: (error) => {
      toast({
        title: 'Event not cancelled',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  if (eventQuery.isPending) return <LoadingState label="Loading event…" />;
  if (eventQuery.isError || !event) {
    return (
      <ErrorState
        title="Event not available"
        description={
          isApiError(eventQuery.error)
            ? eventQuery.error.message
            : 'This event does not exist or is private.'
        }
        onRetry={() => void eventQuery.refetch()}
      />
    );
  }

  const cancelled = event.status === 'cancelled';
  const ended = now !== null && new Date(event.endsAt).getTime() <= now && !event.isLive;
  const closed = cancelled || (ended && event.status !== 'live');

  return (
    <div className="animate-fade-up" data-testid="event-detail">
      <Link
        to="/events"
        className="inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All events
      </Link>

      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {event.isLive ? (
              <Badge tone="ember" icon={<Radio className="size-3" aria-hidden="true" />}>
                Live now
              </Badge>
            ) : null}
            {cancelled ? <Badge tone="danger">Cancelled</Badge> : null}
            {!event.isLive && !closed ? <Badge tone="neutral">Scheduled</Badge> : null}
            {closed && !cancelled ? <Badge tone="neutral">Ended</Badge> : null}
            <Badge tone="neutral">
              {event.visibility === 'public'
                ? 'Public event'
                : event.visibility === 'community'
                  ? 'Room members'
                  : 'Invite only'}
            </Badge>
          </div>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">{event.title}</h1>
          <p className="mt-2 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-cream-400">
            {event.description || 'No description yet.'}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {event.host ? (
            <Button
              variant="ghost"
              onClick={() => setReportOpen(true)}
              leftIcon={<Flag className="size-4" aria-hidden="true" />}
              data-testid="event-report"
            >
              Report event
            </Button>
          ) : null}
          {event.roomId ? (
            <Link to={`/rooms/${event.roomId}`} className="shrink-0" data-testid="event-join-room">
              <Button
                variant={event.isLive ? 'primary' : 'secondary'}
                leftIcon={
                  event.isLive ? (
                    <Radio className="size-4" aria-hidden="true" />
                  ) : (
                    <MapPin className="size-4" aria-hidden="true" />
                  )
                }
              >
                {event.isLive ? 'Join room live' : 'Open room'}
              </Button>
            </Link>
          ) : null}
        </div>
      </div>
      {event.host ? (
        <SafetyReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          reportedUserId={event.host.id}
          reportedName={event.host.displayName}
          contextType="event"
          contextId={event.id}
        />
      ) : null}

      {cancelled ? (
        <p
          className="mt-4 rounded-md border border-danger-500/30 bg-danger-500/10 px-3 py-2 text-sm text-danger-200"
          data-testid="event-cancelled-note"
        >
          This event was cancelled
          {event.cancelledAt ? ` on ${formatDateTime(event.cancelledAt)}` : ''}. Everyone who RSVPed
          was notified.
        </p>
      ) : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <Panel className="p-5 sm:p-6">
          <h2 className="text-lg text-cream-50">Details</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <CalendarClock className="mt-0.5 size-4 shrink-0 text-ember-400" aria-hidden="true" />
              <div>
                <dt className="text-cream-500">Starts</dt>
                <dd className="text-cream-100">{formatDateTime(event.startsAt, event.timezone)}</dd>
                <dd className="text-xs text-cream-500">{event.timezone}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 size-4 shrink-0 text-iris-300" aria-hidden="true" />
              <div>
                <dt className="text-cream-500">Duration</dt>
                <dd className="text-cream-100">{event.durationMinutes} minutes</dd>
                <dd className="text-xs text-cream-500">
                  Ends {formatDateTime(event.endsAt, event.timezone)}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <MapPin className="mt-0.5 size-4 shrink-0 text-tide-300" aria-hidden="true" />
              <div>
                <dt className="text-cream-500">Room</dt>
                <dd className="text-cream-100">
                  {event.room ? (
                    <Link
                      to={`/rooms/${event.room.id}`}
                      className="text-ember-300 underline-offset-2 hover:underline"
                    >
                      {event.room.name}
                    </Link>
                  ) : (
                    'Room removed'
                  )}
                </dd>
                {event.room ? (
                  <dd className="text-xs text-cream-500">Visibility: {event.room.visibility}</dd>
                ) : null}
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 size-4 shrink-0 text-cream-400" aria-hidden="true" />
              <div>
                <dt className="text-cream-500">Host</dt>
                <dd className="text-cream-100">
                  {event.host ? (
                    <Link
                      to={`/u/${event.host.username}`}
                      className="text-ember-300 underline-offset-2 hover:underline"
                    >
                      {event.host.displayName}
                    </Link>
                  ) : (
                    'Former member'
                  )}
                </dd>
              </div>
            </div>
          </dl>
        </Panel>

        <div className="flex flex-col gap-5">
          <Panel className="p-5" data-testid="event-rsvp-panel">
            <h2 className="text-lg text-cream-50">Your RSVP</h2>
            <p className="mt-1 text-sm text-cream-400">
              {event.goingCount} going · {event.interestedCount} interested
              {event.capacity !== null ? ` · capacity ${event.capacity}` : ''}
            </p>
            {event.myRsvp ? (
              <p className="mt-2 text-sm text-cream-200" data-testid="event-my-rsvp">
                You replied: <strong>{rsvpLabel(event.myRsvp)}</strong>
              </p>
            ) : (
              <p className="mt-2 text-sm text-cream-500">You have not replied yet.</p>
            )}
            {closed ? (
              <p className="mt-3 text-sm text-cream-400">
                {cancelled ? 'This event was cancelled.' : 'This event has ended.'}
              </p>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {(
                  [
                    ['going', 'Going'],
                    ['interested', 'Interested'],
                    ['not_going', 'Decline'],
                  ] as const
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={event.myRsvp === value ? 'primary' : 'secondary'}
                    loading={rsvp.isPending && rsvp.variables === value}
                    onClick={() => rsvp.mutate(value)}
                    data-testid={`rsvp-${value}`}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            )}
            <p className="mt-4 text-xs leading-relaxed text-cream-500">
              Reminder notifications go out 15 minutes before the start time (or the lead time this
              server is configured with) to people who chose Going or Interested. You can turn event
              reminders off in notification settings.
            </p>
          </Panel>

          {event.canManage && !cancelled ? (
            <Panel tone="outline" className="p-5">
              <h2 className="text-lg text-cream-50">Host controls</h2>
              <p className="mt-1 text-sm text-cream-400">
                Cancelling tells everyone with a Going or Interested RSVP.
              </p>
              <div className="mt-4">
                <Button
                  variant="danger"
                  size="sm"
                  loading={cancel.isPending}
                  leftIcon={<XCircle className="size-4" aria-hidden="true" />}
                  onClick={() => cancel.mutate()}
                  data-testid="event-cancel"
                >
                  Cancel event
                </Button>
              </div>
            </Panel>
          ) : null}
        </div>
      </div>
    </div>
  );
}
