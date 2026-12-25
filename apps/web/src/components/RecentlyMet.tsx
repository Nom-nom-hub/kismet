import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, X } from 'lucide-react';
import type { RecentlyMetListResponse } from '@kismet/shared';
import { Avatar, Badge, Button, Panel, PresenceDot, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

/** Members met through random matchmaking calls, with reconnect, friend and block actions. */
export function RecentlyMetSection() {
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
    <section className="mt-2" aria-labelledby="recently-met" data-testid="recently-met">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
            From your calls
          </p>
          <h1 id="recently-met" className="mt-1 text-3xl text-cream-50 sm:text-4xl">
            Recently met
          </h1>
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
