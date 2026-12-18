import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Flag, Link2, LogOut, Send, Trash2, UserMinus, UserPlus } from 'lucide-react';
import type {
  CircleDetail as CircleDetailType,
  CirclePostDto,
  CirclePostsResponse,
  EventListResponse,
  RoomListResponse,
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
  Textarea,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime } from '../lib/rooms';
import { SafetyReportDialog } from '../components/SafetyReportDialog';

const SELECT_CLASS =
  'h-10 w-full rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none';

const POLICY_LABEL: Record<string, string> = {
  open: 'Open to join',
  request: 'Request to join',
  invite: 'Invite only',
};

function PostCard({
  circleId,
  post,
  canModerate,
  myUserId,
  onChanged,
}: {
  circleId: string;
  post: CirclePostDto;
  canModerate: boolean;
  myUserId: string;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [reply, setReply] = useState('');
  const replyMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/circles/${circleId}/posts/${post.id}/replies`, {
        method: 'POST',
        body: { body: reply.trim() },
      }),
    onSuccess: () => {
      setReply('');
      onChanged();
    },
    onError: (error) =>
      toast({
        title: 'Reply not posted',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });
  const deleteMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/circles/${circleId}/posts/${post.id}`, { method: 'DELETE' }),
    onSuccess: onChanged,
    onError: (error) =>
      toast({
        title: 'Post not deleted',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      }),
  });

  const submitReply = (event: FormEvent) => {
    event.preventDefault();
    if (reply.trim().length === 0) return;
    replyMutation.mutate();
  };

  return (
    <Panel className="p-4" data-testid="circle-post">
      <div className="flex items-start gap-3">
        <Avatar
          name={post.author?.displayName ?? 'Member'}
          src={post.author?.avatarUrl ?? undefined}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-cream-100">
            {post.author?.displayName ?? 'Former member'}
            <span className="ml-2 text-xs font-normal text-cream-500">
              {new Date(post.createdAt).toLocaleString()}
            </span>
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-cream-200">{post.body}</p>
        </div>
        {post.author?.id === myUserId || canModerate ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label="Delete post"
            loading={deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {post.replies.length > 0 ? (
        <ul className="mt-4 space-y-2 border-l-2 border-white/10 pl-3">
          {post.replies.map((item) => (
            <li key={item.id} className="text-sm">
              <span className="font-medium text-cream-100">
                {item.author?.displayName ?? 'Former member'}
              </span>
              <span className="ml-2 text-xs text-cream-500">
                {new Date(item.createdAt).toLocaleString()}
              </span>
              <p className="whitespace-pre-wrap text-cream-300">{item.body}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={submitReply} className="mt-3 flex gap-2">
        <label className="sr-only" htmlFor={`reply-${post.id}`}>
          Reply to post
        </label>
        <Input
          id={`reply-${post.id}`}
          value={reply}
          onChange={(event) => setReply(event.target.value)}
          placeholder="Write a reply"
          maxLength={1000}
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          loading={replyMutation.isPending}
          disabled={reply.trim().length === 0}
          leftIcon={<Send className="size-3.5" aria-hidden="true" />}
        >
          Reply
        </Button>
      </form>
    </Panel>
  );
}

export function CircleDetail() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { me } = useAuth();
  const { toast } = useToast();
  const myUserId = me?.user.id ?? '';
  const [joinMessage, setJoinMessage] = useState('');
  const [postBody, setPostBody] = useState('');
  const [inviteUsername, setInviteUsername] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [roomLinkId, setRoomLinkId] = useState('');
  const [eventLinkId, setEventLinkId] = useState('');

  const detailQuery = useQuery({
    queryKey: ['circle', id],
    queryFn: () => apiRequest<CircleDetailType>(`/api/v1/circles/${id}`),
    enabled: Boolean(id),
  });
  const circle = detailQuery.data;
  const postsQuery = useQuery({
    queryKey: ['circle-posts', id],
    queryFn: () => apiRequest<CirclePostsResponse>(`/api/v1/circles/${id}/posts`),
    enabled: Boolean(id && circle?.isMember),
  });
  const roomsQuery = useQuery({
    queryKey: ['rooms', 'circle-link-options'],
    queryFn: () => apiRequest<RoomListResponse>('/api/v1/rooms?limit=50'),
    enabled: Boolean(circle?.canManage),
  });
  const eventsQuery = useQuery({
    queryKey: ['events', 'circle-link-options'],
    queryFn: () => apiRequest<EventListResponse>('/api/v1/events?scope=mine&limit=50'),
    enabled: Boolean(circle?.canManage),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['circle', id] });
    void queryClient.invalidateQueries({ queryKey: ['circle-posts', id] });
    void queryClient.invalidateQueries({ queryKey: ['my-circles'] });
    void queryClient.invalidateQueries({ queryKey: ['circles'] });
  };
  const onError = (title: string) => (error: unknown) =>
    toast({
      title,
      description: isApiError(error) ? error.message : 'Try again.',
      variant: 'danger',
    });

  const join = useMutation({
    mutationFn: () =>
      apiRequest<{ status: 'joined' | 'requested' }>(`/api/v1/circles/${id}/join`, {
        method: 'POST',
        body: { ...(joinMessage.trim() ? { message: joinMessage.trim() } : {}) },
      }),
    onSuccess: (result) => {
      setJoinMessage('');
      toast({
        title: result.status === 'joined' ? 'You joined the circle' : 'Join request sent',
        variant: 'success',
      });
      refresh();
    },
    onError: onError('Could not join the circle'),
  });
  const cancelRequest = useMutation({
    mutationFn: () => apiRequest(`/api/v1/circles/${id}/requests/mine`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Request cancelled', variant: 'success' });
      refresh();
    },
    onError: onError('Could not cancel the request'),
  });
  const leave = useMutation({
    mutationFn: () => apiRequest(`/api/v1/circles/${id}/leave`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'You left the circle', variant: 'success' });
      refresh();
    },
    onError: onError('Could not leave the circle'),
  });
  const close = useMutation({
    mutationFn: () => apiRequest(`/api/v1/circles/${id}/close`, { method: 'POST' }),
    onSuccess: () => {
      toast({ title: 'Circle closed', variant: 'success' });
      refresh();
    },
    onError: onError('Could not close the circle'),
  });
  const post = useMutation({
    mutationFn: () =>
      apiRequest<CirclePostDto>(`/api/v1/circles/${id}/posts`, {
        method: 'POST',
        body: { body: postBody.trim() },
      }),
    onSuccess: () => {
      setPostBody('');
      refresh();
    },
    onError: onError('Post not published'),
  });
  const invite = useMutation({
    mutationFn: () =>
      apiRequest(`/api/v1/circles/${id}/invitations`, {
        method: 'POST',
        body: { username: inviteUsername.trim().toLowerCase() },
      }),
    onSuccess: () => {
      setInviteUsername('');
      toast({ title: 'Invitation sent', variant: 'success' });
      refresh();
    },
    onError: onError('Invitation not sent'),
  });
  const respondRequest = useMutation({
    mutationFn: (input: { requestId: string; approve: boolean }) =>
      apiRequest(
        `/api/v1/circles/${id}/requests/${input.requestId}/${input.approve ? 'approve' : 'reject'}`,
        { method: 'POST' },
      ),
    onSuccess: (_data, input) => {
      toast({ title: input.approve ? 'Member approved' : 'Request rejected', variant: 'success' });
      refresh();
    },
    onError: onError('Could not answer the request'),
  });
  const removeMember = useMutation({
    mutationFn: (userId: string) =>
      apiRequest(`/api/v1/circles/${id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Member removed', variant: 'success' });
      refresh();
    },
    onError: onError('Could not remove the member'),
  });
  const setRole = useMutation({
    mutationFn: (input: { userId: string; role: 'moderator' | 'member' }) =>
      apiRequest(`/api/v1/circles/${id}/members/${input.userId}`, {
        method: 'PATCH',
        body: { role: input.role },
      }),
    onSuccess: () => {
      toast({ title: 'Role updated', variant: 'success' });
      refresh();
    },
    onError: onError('Could not update the role'),
  });
  const linkItem = useMutation({
    mutationFn: (body: { roomId?: string; eventId?: string }) =>
      apiRequest(`/api/v1/circles/${id}/links`, { method: 'POST', body }),
    onSuccess: () => {
      setRoomLinkId('');
      setEventLinkId('');
      toast({ title: 'Linked to the circle', variant: 'success' });
      refresh();
    },
    onError: onError('Could not link that item'),
  });

  if (detailQuery.isPending) return <LoadingState label="Loading circle…" />;
  if (detailQuery.isError || !circle) {
    return (
      <ErrorState
        title="Circle not found"
        description="It may be private, closed, or removed."
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const closed = circle.status === 'closed';
  const isOwner = circle.myRole === 'owner';
  const maxDepth = circle.maxMembers;
  const linkableRooms = (roomsQuery.data?.rooms ?? []).filter(
    (room) =>
      room.owner?.id === myUserId && !circle.linkedRooms.some((linked) => linked.id === room.id),
  );
  const linkableEvents = (eventsQuery.data?.events ?? []).filter(
    (event) => event.canManage && !circle.linkedEvents.some((linked) => linked.id === event.id),
  );

  return (
    <div className="animate-fade-up" data-testid="circle-detail">
      <Link
        to="/circles"
        className="inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        All circles
      </Link>

      <Panel className="mt-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl text-cream-50 sm:text-3xl">{circle.name}</h1>
              <Badge tone={circle.joinPolicy === 'open' ? 'tide' : 'neutral'}>
                {POLICY_LABEL[circle.joinPolicy]}
              </Badge>
              {closed ? <Badge tone="warning">Closed</Badge> : null}
              {!circle.discoverable ? <Badge tone="neutral">Unlisted</Badge> : null}
            </div>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream-300">
              {circle.description || 'No description yet.'}
            </p>
            <p className="mt-2 text-xs text-cream-500">
              Owner {circle.owner?.displayName ?? 'member'} · {circle.memberCount} /{' '}
              {circle.maxMembers} members · created{' '}
              {new Date(circle.createdAt).toLocaleDateString()}
            </p>
            {circle.tags.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {circle.tags.map((tag) => (
                  <Badge key={tag} tone="iris">
                    {tag}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {circle.owner ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setReportOpen(true)}
                leftIcon={<Flag className="size-3.5" aria-hidden="true" />}
              >
                Report circle
              </Button>
            ) : null}
            {!circle.isMember && !closed ? (
              <>
                {circle.hasPendingRequest ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={cancelRequest.isPending}
                    onClick={() => cancelRequest.mutate()}
                  >
                    Cancel join request
                  </Button>
                ) : circle.joinPolicy === 'invite' ? (
                  <Badge tone="neutral">Invite only — ask a member</Badge>
                ) : (
                  <Button
                    size="sm"
                    loading={join.isPending}
                    onClick={() => join.mutate()}
                    data-testid="circle-join"
                  >
                    {circle.joinPolicy === 'open' ? 'Join circle' : 'Request to join'}
                  </Button>
                )}
              </>
            ) : null}
            {circle.isMember && !isOwner ? (
              <Button
                size="sm"
                variant="secondary"
                loading={leave.isPending}
                onClick={() => leave.mutate()}
                data-testid="circle-leave"
                leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
              >
                Leave
              </Button>
            ) : null}
            {isOwner && !closed ? (
              <Button
                size="sm"
                variant="danger"
                loading={close.isPending}
                onClick={() => close.mutate()}
                data-testid="circle-close"
              >
                Close circle
              </Button>
            ) : null}
          </div>
        </div>

        {!circle.isMember &&
        circle.joinPolicy === 'request' &&
        !circle.hasPendingRequest &&
        !closed ? (
          <div className="mt-4 max-w-md">
            <Field id="circle-join-message" label="Message to the owner (optional)">
              <Textarea
                id="circle-join-message"
                value={joinMessage}
                onChange={(event) => setJoinMessage(event.target.value)}
                maxLength={300}
                rows={2}
                placeholder="Say why you would like to join"
              />
            </Field>
          </div>
        ) : null}

        {circle.canManage && !closed ? (
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="text-sm font-medium text-cream-100">Invite a member</p>
            <form
              className="mt-2 flex max-w-md flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (inviteUsername.trim()) invite.mutate();
              }}
            >
              <label className="sr-only" htmlFor="circle-invite-username">
                Username to invite
              </label>
              <Input
                id="circle-invite-username"
                value={inviteUsername}
                onChange={(event) => setInviteUsername(event.target.value)}
                placeholder="username"
                data-testid="circle-invite-input"
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                loading={invite.isPending}
                disabled={!inviteUsername.trim()}
                leftIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                data-testid="circle-invite-submit"
              >
                Invite
              </Button>
            </form>
          </div>
        ) : null}
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_0.6fr]">
        <div className="space-y-6">
          {circle.isMember ? (
            <section aria-labelledby="circle-feed">
              <h2 id="circle-feed" className="text-xl text-cream-50">
                Discussion
              </h2>
              {!closed ? (
                <form
                  className="mt-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (postBody.trim()) post.mutate();
                  }}
                >
                  <label className="sr-only" htmlFor="circle-post-body">
                    Write a post
                  </label>
                  <Textarea
                    id="circle-post-body"
                    value={postBody}
                    onChange={(event) => setPostBody(event.target.value)}
                    placeholder="Share something with the circle"
                    maxLength={2000}
                    rows={3}
                    data-testid="circle-post-input"
                  />
                  <Button
                    className="mt-2"
                    type="submit"
                    loading={post.isPending}
                    disabled={postBody.trim().length === 0}
                    data-testid="circle-post-submit"
                  >
                    Post
                  </Button>
                </form>
              ) : (
                <p className="mt-2 text-sm text-cream-400">This circle is closed and read-only.</p>
              )}
              <div className="mt-4 space-y-3">
                {postsQuery.isPending ? (
                  <LoadingState label="Loading discussion…" />
                ) : postsQuery.isError ? (
                  <ErrorState
                    title="Could not load the discussion"
                    onRetry={() => void postsQuery.refetch()}
                  />
                ) : (postsQuery.data?.posts ?? []).length === 0 ? (
                  <p className="text-sm text-cream-400">
                    No posts yet. Start the conversation with something the circle cares about.
                  </p>
                ) : (
                  postsQuery.data?.posts.map((item) => (
                    <PostCard
                      key={item.id}
                      circleId={circle.id}
                      post={item}
                      canModerate={circle.canManage}
                      myUserId={myUserId}
                      onChanged={refresh}
                    />
                  ))
                )}
              </div>
            </section>
          ) : (
            <Panel tone="outline" className="p-5">
              <h2 className="text-lg text-cream-50">Discussion is for members</h2>
              <p className="mt-1 text-sm text-cream-400">
                Join this circle to read and write in its private feed.
              </p>
            </Panel>
          )}

          {circle.canManage ? (
            <section aria-labelledby="circle-requests">
              <h2 id="circle-requests" className="text-xl text-cream-50">
                Pending requests
              </h2>
              {circle.pendingRequests.length === 0 ? (
                <p className="mt-2 text-sm text-cream-400">No pending join requests.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {circle.pendingRequests.map((request) => (
                    <li key={request.id}>
                      <Panel className="flex flex-wrap items-center justify-between gap-3 p-3">
                        <div className="min-w-0">
                          <Link
                            to={`/u/${request.user.username}`}
                            className="text-sm font-medium text-cream-100 hover:text-ember-300"
                          >
                            {request.user.displayName}
                          </Link>
                          <p className="text-xs text-cream-400">
                            @{request.user.username}
                            {request.message ? ` · “${request.message}”` : ''}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            loading={respondRequest.isPending}
                            onClick={() =>
                              respondRequest.mutate({ requestId: request.id, approve: true })
                            }
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={respondRequest.isPending}
                            onClick={() =>
                              respondRequest.mutate({ requestId: request.id, approve: false })
                            }
                          >
                            Reject
                          </Button>
                        </div>
                      </Panel>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}
        </div>

        <aside className="space-y-6">
          <Panel className="p-5" data-testid="circle-members">
            <h2 className="text-lg text-cream-50">
              Members ({circle.members.length}/{maxDepth})
            </h2>
            <ul className="mt-3 space-y-2">
              {circle.members.map((member) => (
                <li key={member.user.id} className="flex items-center justify-between gap-2">
                  <Link
                    to={`/u/${member.user.username}`}
                    className="flex min-w-0 items-center gap-2 text-sm text-cream-100 hover:text-ember-300"
                  >
                    <Avatar
                      name={member.user.displayName}
                      src={member.user.avatarUrl ?? undefined}
                      size="sm"
                    />
                    <span className="truncate">{member.user.displayName}</span>
                  </Link>
                  <div className="flex shrink-0 items-center gap-1">
                    <Badge tone={member.role === 'owner' ? 'ember' : 'neutral'}>
                      {member.role}
                    </Badge>
                    {isOwner && member.role !== 'owner' ? (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setRole.mutate({
                              userId: member.user.id,
                              role: member.role === 'moderator' ? 'member' : 'moderator',
                            })
                          }
                        >
                          {member.role === 'moderator' ? 'Demote' : 'Make mod'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${member.user.displayName}`}
                          loading={removeMember.isPending}
                          onClick={() => removeMember.mutate(member.user.id)}
                        >
                          <UserMinus className="size-3.5" aria-hidden="true" />
                        </Button>
                      </>
                    ) : null}
                    {circle.canManage &&
                    !isOwner &&
                    member.role === 'member' &&
                    member.user.id !== myUserId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${member.user.displayName}`}
                        loading={removeMember.isPending}
                        onClick={() => removeMember.mutate(member.user.id)}
                      >
                        <UserMinus className="size-3.5" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel className="p-5" data-testid="circle-linked">
            <h2 className="flex items-center gap-2 text-lg text-cream-50">
              <Link2 className="size-4 text-iris-300" aria-hidden="true" />
              Linked rooms and events
            </h2>
            {circle.linkedRooms.length === 0 && circle.linkedEvents.length === 0 ? (
              <p className="mt-2 text-sm text-cream-400">Nothing linked yet.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {circle.linkedRooms.map((room) => (
                  <li key={room.id}>
                    <Link to={`/rooms/${room.id}`} className="text-cream-100 hover:text-ember-300">
                      Room: {room.name}
                    </Link>
                  </li>
                ))}
                {circle.linkedEvents.map((event) => (
                  <li key={event.id}>
                    <Link
                      to={`/events/${event.id}`}
                      className="text-cream-100 hover:text-ember-300"
                    >
                      Event: {event.title}
                    </Link>
                    <p className="text-xs text-cream-500">
                      {formatDateTime(event.startsAt, 'UTC')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {circle.canManage && !closed ? (
              <div className="mt-4 space-y-3">
                {linkableRooms.length > 0 ? (
                  <div className="flex gap-2">
                    <select
                      className={SELECT_CLASS}
                      aria-label="Room to link"
                      value={roomLinkId}
                      onChange={(event) => setRoomLinkId(event.target.value)}
                    >
                      <option value="">Link one of your rooms…</option>
                      {linkableRooms.map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.name}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!roomLinkId}
                      loading={linkItem.isPending}
                      onClick={() => linkItem.mutate({ roomId: roomLinkId })}
                    >
                      Link
                    </Button>
                  </div>
                ) : null}
                {linkableEvents.length > 0 ? (
                  <div className="flex gap-2">
                    <select
                      className={SELECT_CLASS}
                      aria-label="Event to link"
                      value={eventLinkId}
                      onChange={(event) => setEventLinkId(event.target.value)}
                    >
                      <option value="">Link one of your events…</option>
                      {linkableEvents.map((event) => (
                        <option key={event.id} value={event.id}>
                          {event.title}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!eventLinkId}
                      loading={linkItem.isPending}
                      onClick={() => linkItem.mutate({ eventId: eventLinkId })}
                    >
                      Link
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Panel>
        </aside>
      </div>

      {circle.owner ? (
        <SafetyReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          reportedUserId={circle.owner.id}
          reportedName={circle.name}
          contextType="other"
          contextId={circle.id}
        />
      ) : null}
    </div>
  );
}
