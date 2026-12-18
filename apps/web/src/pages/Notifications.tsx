import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bell,
  CalendarClock,
  CheckCheck,
  MessageSquare,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { NotificationDto, NotificationListResponse } from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

function labelFor(notification: NotificationDto): string {
  switch (notification.type) {
    case 'friend_request':
      return `${notification.actor?.displayName ?? 'A member'} sent you a friend request`;
    case 'friend_accepted':
      return `${notification.actor?.displayName ?? 'A member'} accepted your friend request`;
    case 'message':
      return `New message from ${notification.actor?.displayName ?? 'a member'}`;
    case 'matchmaking_reconnect':
      return `${notification.actor?.displayName ?? 'A member'} wants to reconnect`;
    case 'security':
      return notification.data.event === 'password_reset'
        ? 'Your password was reset'
        : notification.data.event === 'sessions_revoked_all'
          ? 'All other sessions were signed out'
          : 'Your password was changed';
    case 'moderation':
      return 'A moderation update is available';
    case 'room_invite':
      if (notification.data.kind === 'request_approved') {
        return `Your request to join ${String(notification.data.roomName ?? 'a room')} was approved`;
      }
      return `${notification.actor?.displayName ?? 'A member'} invited you to ${String(notification.data.roomName ?? 'a room')}`;
    case 'event_reminder':
      return `${String(notification.data.title ?? 'An event')} starts soon`;
    case 'event_cancelled':
      return `${String(notification.data.title ?? 'An event')} was cancelled`;
    default:
      return 'Notification';
  }
}

function linkFor(notification: NotificationDto): string | null {
  if (notification.type === 'room_invite' && notification.entityId) {
    return `/rooms/${notification.entityId}`;
  }
  if (
    (notification.type === 'event_reminder' || notification.type === 'event_cancelled') &&
    notification.entityId
  ) {
    return `/events/${notification.entityId}`;
  }
  if (notification.type === 'message' && notification.entityId) {
    return `/messages?c=${notification.entityId}`;
  }
  if (notification.type === 'friend_request' || notification.type === 'friend_accepted') {
    return '/friends';
  }
  if (notification.type === 'matchmaking_reconnect' && notification.actor) {
    return `/u/${notification.actor.username}`;
  }
  if (notification.type === 'security') return '/settings/sessions';
  return null;
}

function iconFor(type: NotificationDto['type']) {
  if (type === 'message') return <MessageSquare className="size-4" aria-hidden="true" />;
  if (type === 'security') return <ShieldCheck className="size-4" aria-hidden="true" />;
  if (type === 'matchmaking_reconnect') return <UserPlus className="size-4" aria-hidden="true" />;
  if (type === 'room_invite') return <Users className="size-4" aria-hidden="true" />;
  if (type === 'event_reminder' || type === 'event_cancelled')
    return <CalendarClock className="size-4" aria-hidden="true" />;
  return <Bell className="size-4" aria-hidden="true" />;
}

/** In-app notification history with mark-read controls. */
export function Notifications() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiRequest<NotificationListResponse>('/api/v1/notifications?limit=50'),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => apiRequest(`/api/v1/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: invalidate,
    onError: (error) => {
      toast({
        title: 'Could not mark as read',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const markAll = useMutation({
    mutationFn: () => apiRequest('/api/v1/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'All notifications marked as read', variant: 'success' });
      invalidate();
    },
    onError: (error) => {
      toast({
        title: 'Could not mark all as read',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const data = query.data;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
            Stay up to date
          </p>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Notifications</h1>
        </div>
        {data && data.unreadCount > 0 ? (
          <div className="flex items-center gap-2">
            <Badge tone="ember">{data.unreadCount} unread</Badge>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<CheckCheck className="size-3.5" aria-hidden="true" />}
              loading={markAll.isPending}
              onClick={() => markAll.mutate()}
            >
              Mark all read
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-6">
        {query.isPending ? (
          <LoadingState label="Loading notifications…" />
        ) : query.isError ? (
          <ErrorState
            title="We could not load notifications"
            description="Check your connection and try again."
            onRetry={() => void query.refetch()}
          />
        ) : data && data.notifications.length === 0 ? (
          <EmptyState
            icon={<Bell className="size-5" aria-hidden="true" />}
            title="No notifications yet"
            description="Friend requests, messages, reconnect invites and security alerts will appear here."
          />
        ) : (
          <ul className="space-y-2" data-testid="notifications-list">
            {data?.notifications.map((notification) => {
              const href = linkFor(notification);
              const unread = !notification.readAt;
              return (
                <li key={notification.id}>
                  <Panel
                    className={`flex items-start gap-3 p-4 ${unread ? 'border-ember-500/25' : ''}`}
                    data-testid={unread ? 'notification-unread' : 'notification-read'}
                  >
                    <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-ember-400">
                      {iconFor(notification.type)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm text-cream-100">{labelFor(notification)}</p>
                        {unread ? (
                          <button
                            type="button"
                            className="text-xs text-ember-400 hover:underline"
                            onClick={() => markRead.mutate(notification.id)}
                          >
                            Mark read
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-cream-500">
                        {notification.actor ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Avatar
                              name={notification.actor.displayName}
                              src={notification.actor.avatarUrl ?? undefined}
                              size="xs"
                            />
                            @{notification.actor.username}
                          </span>
                        ) : null}
                        <time dateTime={notification.createdAt}>
                          {new Date(notification.createdAt).toLocaleString()}
                        </time>
                        {href ? (
                          <Link to={href} className="text-ember-400 hover:underline">
                            Open
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </Panel>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
