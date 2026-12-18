import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { MessageSquare, ShieldBan, UserCheck, UserPlus, Users } from 'lucide-react';
import type {
  BlockedUser,
  ConversationSummary,
  FriendListResponse,
  FriendSuggestion,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  PresenceDot,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';

function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : 'Try again.';
}

/** Friends, requests, suggestions and blocked members in one place. */
export function Friends() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  const friendsQuery = useQuery({
    queryKey: ['friends'],
    queryFn: () => apiRequest<FriendListResponse>('/api/v1/friends'),
  });
  const suggestionsQuery = useQuery({
    queryKey: ['friend-suggestions'],
    queryFn: () => apiRequest<{ suggestions: FriendSuggestion[] }>('/api/v1/friends/suggestions'),
  });
  const blocksQuery = useQuery({
    queryKey: ['blocks'],
    queryFn: () => apiRequest<{ blocked: BlockedUser[] }>('/api/v1/blocks'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['friends'] });
    void queryClient.invalidateQueries({ queryKey: ['friend-suggestions'] });
    void queryClient.invalidateQueries({ queryKey: ['blocks'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
  };

  const action = useMutation({
    mutationFn: async (input: { kind: string; id?: string; username?: string }) => {
      switch (input.kind) {
        case 'accept':
          return apiRequest(`/api/v1/friends/requests/${input.id}/accept`, { method: 'POST' });
        case 'decline':
          return apiRequest(`/api/v1/friends/requests/${input.id}/decline`, { method: 'POST' });
        case 'cancel':
          return apiRequest(`/api/v1/friends/requests/${input.id}`, { method: 'DELETE' });
        case 'request':
          return apiRequest('/api/v1/friends/requests', {
            method: 'POST',
            body: { username: input.username },
          });
        case 'remove':
          return apiRequest(`/api/v1/friends/${input.id}`, { method: 'DELETE' });
        case 'block':
          return apiRequest('/api/v1/blocks', {
            method: 'POST',
            body: { userId: input.id },
          });
        case 'unblock':
          return apiRequest(`/api/v1/blocks/${input.id}`, { method: 'DELETE' });
        default:
          return null;
      }
    },
    onSuccess: (_data, input) => {
      const labels: Record<string, string> = {
        accept: 'Friend request accepted',
        decline: 'Friend request declined',
        cancel: 'Friend request cancelled',
        request: 'Friend request sent',
        remove: 'Friend removed',
        block: 'Member blocked',
        unblock: 'Member unblocked',
      };
      toast({ title: labels[input.kind] ?? 'Done', variant: 'success' });
      refresh();
    },
    onError: (error) => {
      toast({ title: 'Action failed', description: errorMessage(error), variant: 'danger' });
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
        description: errorMessage(error),
        variant: 'danger',
      });
    },
  });

  const data = friendsQuery.data;

  return (
    <div className="animate-fade-up">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
            Stay for the people
          </p>
          <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Friends</h1>
          <p className="mt-2 text-sm text-cream-400">
            Accept requests, keep in touch and find members who share your interests.
          </p>
        </div>
        {data ? (
          <Badge tone="tide">
            <PresenceDot status="online" />
            {data.onlineCount} of {data.friends.length} online
          </Badge>
        ) : null}
      </div>

      {friendsQuery.isPending ? (
        <div className="mt-6">
          <LoadingState label="Loading your friends…" />
        </div>
      ) : friendsQuery.isError ? (
        <div className="mt-6">
          <ErrorState
            title="We could not load your friends"
            description="Check your connection and try again."
            onRetry={() => void friendsQuery.refetch()}
          />
        </div>
      ) : (
        <>
          {data && data.incoming.length > 0 ? (
            <section
              className="mt-6"
              aria-labelledby="incoming-requests"
              data-testid="friends-incoming"
            >
              <h2 id="incoming-requests" className="text-xl text-cream-50">
                Friend requests
              </h2>
              <ul className="mt-3 space-y-3">
                {data.incoming.map((request) => (
                  <li key={request.id}>
                    <Panel className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3">
                        <Avatar name={request.user.displayName} size="sm" />
                        <div>
                          <Link
                            to={`/u/${request.user.username}`}
                            className="font-medium text-cream-50 hover:text-ember-300"
                          >
                            {request.user.displayName}
                          </Link>
                          <p className="text-xs text-cream-400">@{request.user.username}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          leftIcon={<UserCheck className="size-3.5" aria-hidden="true" />}
                          loading={action.isPending}
                          onClick={() => action.mutate({ kind: 'accept', id: request.id })}
                        >
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={action.isPending}
                          onClick={() => action.mutate({ kind: 'decline', id: request.id })}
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

          <section className="mt-8" aria-labelledby="friends-list">
            <div className="flex items-center justify-between gap-3">
              <h2 id="friends-list" className="text-xl text-cream-50">
                Your friends
              </h2>
              <Badge tone="neutral">{data?.friends.length ?? 0}</Badge>
            </div>
            {data && data.friends.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  icon={<Users className="size-5" aria-hidden="true" />}
                  title="No friends yet"
                  description="Send a request from Discover, a profile or your recently met list."
                  action={
                    <Link to="/discover">
                      <Button size="sm">Find people</Button>
                    </Link>
                  }
                />
              </div>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="friends-list">
                {data?.friends.map((friend) => (
                  <li key={friend.id}>
                    <Panel
                      className="flex h-full flex-col p-4"
                      data-testid={`friend-card-${friend.username}`}
                    >
                      <div className="flex items-start gap-3">
                        <Avatar
                          name={friend.displayName}
                          src={friend.avatarUrl ?? undefined}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/u/${friend.username}`}
                              className="truncate font-medium text-cream-50 hover:text-ember-300"
                            >
                              {friend.displayName}
                            </Link>
                            {friend.onlineStatus ? (
                              <Badge tone={friend.onlineStatus === 'online' ? 'tide' : 'neutral'}>
                                <PresenceDot status={friend.onlineStatus} />
                                {friend.onlineStatus === 'online' ? 'Online' : 'Offline'}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-xs text-cream-400">@{friend.username}</p>
                        </div>
                      </div>
                      {friend.sharedInterests.length > 0 ? (
                        <p className="mt-2 text-xs text-cream-400">
                          Shares {friend.sharedInterests.slice(0, 3).join(', ')}
                        </p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          leftIcon={<MessageSquare className="size-3.5" aria-hidden="true" />}
                          loading={messageMutation.isPending}
                          onClick={() => messageMutation.mutate(friend.username)}
                        >
                          Message
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => action.mutate({ kind: 'remove', id: friend.id })}
                        >
                          Remove
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<ShieldBan className="size-3.5" aria-hidden="true" />}
                          onClick={() => action.mutate({ kind: 'block', id: friend.id })}
                        >
                          Block
                        </Button>
                      </div>
                    </Panel>
                  </li>
                ))}
              </ul>
            )}

            {data && data.outgoing.length > 0 ? (
              <div className="mt-6">
                <h3 className="text-sm font-medium text-cream-300">Sent requests</h3>
                <ul className="mt-2 space-y-2">
                  {data.outgoing.map((request) => (
                    <li
                      key={request.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-ink-900/50 px-4 py-2.5"
                    >
                      <span className="text-sm text-cream-200">
                        @{request.user.username} · {request.user.displayName}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => action.mutate({ kind: 'cancel', id: request.id })}
                      >
                        Cancel
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <section className="mt-8" aria-labelledby="suggestions">
            <h2 id="suggestions" className="text-xl text-cream-50">
              People you may know
            </h2>
            <p className="mt-1 text-sm text-cream-400">
              Based on shared interests, language, region and people you met in calls.
            </p>
            {suggestionsQuery.data?.suggestions.length ? (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="friend-suggestions">
                {suggestionsQuery.data.suggestions.map((suggestion) => (
                  <li key={suggestion.user.id}>
                    <Panel className="p-4">
                      <div className="flex items-center gap-3">
                        <Avatar
                          name={suggestion.user.displayName}
                          src={suggestion.user.avatarUrl ?? undefined}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/u/${suggestion.user.username}`}
                            className="font-medium text-cream-50 hover:text-ember-300"
                          >
                            {suggestion.user.displayName}
                          </Link>
                          <p className="text-xs text-cream-400">@{suggestion.user.username}</p>
                        </div>
                        <Button
                          size="sm"
                          leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                          loading={action.isPending}
                          onClick={() =>
                            action.mutate({ kind: 'request', username: suggestion.user.username })
                          }
                        >
                          Add
                        </Button>
                      </div>
                      {suggestion.reasons.length > 0 ? (
                        <p className="mt-2 text-xs text-cream-400">
                          {suggestion.reasons.join(' · ')}
                        </p>
                      ) : null}
                    </Panel>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-cream-500">
                No suggestions right now. Add interests to your profile or search in Discover.
              </p>
            )}
          </section>

          {blocksQuery.data && blocksQuery.data.blocked.length > 0 ? (
            <section className="mt-8" aria-labelledby="blocked-list">
              <h2 id="blocked-list" className="text-xl text-cream-50">
                Blocked members
              </h2>
              <p className="mt-1 text-sm text-cream-400">
                Blocked members cannot see your profile, message you or meet you in matching.
              </p>
              <ul className="mt-3 space-y-2">
                {blocksQuery.data.blocked.map((entry) => (
                  <li
                    key={entry.user.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-ink-900/50 px-4 py-2.5"
                  >
                    <span className="text-sm text-cream-200">
                      {entry.user.displayName} · @{entry.user.username}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => action.mutate({ kind: 'unblock', id: entry.user.id })}
                    >
                      Unblock
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
