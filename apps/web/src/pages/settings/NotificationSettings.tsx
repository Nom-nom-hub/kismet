import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import type { OwnPreferences } from '@kismet/shared';
import { Button, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';

type PrefKey =
  | 'notifyFriendRequests'
  | 'notifyMessages'
  | 'notifyReconnects'
  | 'notifySecurity'
  | 'notifyModeration'
  | 'notifyRoomInvites'
  | 'notifyEventReminders';

const ROWS: Array<{ key: PrefKey; title: string; description: string }> = [
  {
    key: 'notifyFriendRequests',
    title: 'Friend requests and accepts',
    description: 'When someone sends you a friend request or accepts yours.',
  },
  {
    key: 'notifyMessages',
    title: 'New messages',
    description:
      'First unread message in a conversation. Follow-up messages update the same notice.',
  },
  {
    key: 'notifyReconnects',
    title: 'Reconnect invites',
    description: 'When someone you met in a call invites you to reconnect.',
  },
  {
    key: 'notifySecurity',
    title: 'Security alerts',
    description: 'Password changes, resets and account security events.',
  },
  {
    key: 'notifyModeration',
    title: 'Moderation updates',
    description: 'Reports and trust and safety updates about your account.',
  },
  {
    key: 'notifyRoomInvites',
    title: 'Room invites',
    description: 'Invitations to rooms when rooms open in a later phase.',
  },
  {
    key: 'notifyEventReminders',
    title: 'Event reminders',
    description: 'Reminders for events you join when events open in a later phase.',
  },
];

/** Per-category notification preferences. Stored on the server and enforced at creation. */
export function NotificationSettings() {
  const { me, setMe } = useAuth();
  const { toast } = useToast();
  const [values, setValues] = useState<Record<PrefKey, boolean>>({
    notifyFriendRequests: me?.preferences.notifyFriendRequests ?? true,
    notifyMessages: me?.preferences.notifyMessages ?? true,
    notifyReconnects: me?.preferences.notifyReconnects ?? true,
    notifySecurity: me?.preferences.notifySecurity ?? true,
    notifyModeration: me?.preferences.notifyModeration ?? true,
    notifyRoomInvites: me?.preferences.notifyRoomInvites ?? true,
    notifyEventReminders: me?.preferences.notifyEventReminders ?? true,
  });
  const [saved, setSaved] = useState(false);

  const mutation = useMutation({
    mutationFn: (payload: Partial<Record<PrefKey, boolean>>) =>
      apiRequest<{ preferences: OwnPreferences }>('/api/v1/me/notifications', {
        method: 'PATCH',
        body: payload,
      }),
    onSuccess: (data) => {
      setSaved(true);
      if (me) setMe({ ...me, preferences: data.preferences });
      toast({ title: 'Notification preferences saved', variant: 'success' });
    },
    onError: (error) => {
      toast({
        title: 'Could not save preferences',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  if (!me) return null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    mutation.mutate(values);
  };

  return (
    <form className="space-y-6" onSubmit={handleSubmit}>
      <Panel className="p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Bell className="size-4 text-ember-400" aria-hidden="true" />
          <h2 className="text-xl text-cream-50">Notification categories</h2>
        </div>
        <p className="mt-1.5 text-sm text-cream-400">
          Turn a category off and Kismet will not create those notifications for you. Security
          alerts stay available here, but you can mute them too.
        </p>
        <div className="mt-5 space-y-3">
          {ROWS.map((row) => (
            <label
              key={row.key}
              htmlFor={`notify-${row.key}`}
              className="flex cursor-pointer items-start gap-3 rounded-md border border-white/10 bg-ink-900/60 p-4 transition-colors hover:border-white/20"
            >
              <input
                id={`notify-${row.key}`}
                type="checkbox"
                checked={values[row.key]}
                onChange={(event) => {
                  setValues((current) => ({ ...current, [row.key]: event.target.checked }));
                  setSaved(false);
                }}
                className="mt-0.5 size-4 shrink-0 accent-ember-500"
              />
              <span>
                <span className="block text-sm font-medium text-cream-100">{row.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-cream-400">
                  {row.description}
                </span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-4 text-xs leading-relaxed text-cream-500">
          Browser push notifications are not built yet. In-app notifications and live updates while
          you are signed in work today.
        </p>
      </Panel>

      {saved ? (
        <p
          role="status"
          className="rounded-md border border-tide-500/30 bg-tide-500/10 px-4 py-3 text-sm text-tide-300"
        >
          Your notification preferences were saved.
        </p>
      ) : null}

      <Button type="submit" loading={mutation.isPending}>
        Save notification preferences
      </Button>
    </form>
  );
}
