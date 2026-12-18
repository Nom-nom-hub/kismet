import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Link2, UserPlus } from 'lucide-react';
import type { RoomDetail, RoomInvitePreview } from '@kismet/shared';
import { Badge, Button, LoadingState, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { formatDateTime, visibilityLabel } from '../lib/rooms';

/** Landing page for invite links: preview validity, then accept to join the room. */
export function RoomInvite() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();

  const previewQuery = useQuery({
    queryKey: ['room-invite-preview', token],
    queryFn: () => apiRequest<RoomInvitePreview>(`/api/v1/room-invites/${token}`),
    enabled: Boolean(token),
    retry: false,
  });

  const accept = useMutation({
    mutationFn: () =>
      apiRequest<{ status: string; room: RoomDetail }>(`/api/v1/room-invites/${token}/accept`, {
        method: 'POST',
      }),
    onSuccess: (result) => {
      toast({
        title: result.status === 'already_member' ? 'You are already a member' : 'Invite accepted',
        variant: 'success',
      });
      navigate(`/rooms/${result.room.id}`, { replace: true });
    },
    onError: (error) => {
      toast({
        title: 'Could not accept invite',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
      void previewQuery.refetch();
    },
  });

  if (previewQuery.isPending) return <LoadingState label="Checking invite…" />;
  if (previewQuery.isError) {
    return (
      <div className="animate-fade-up">
        <Link
          to="/rooms"
          className="inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
        </Link>
        <Panel className="mt-4 p-6">
          <h1 className="text-2xl text-cream-50">Invite not available</h1>
          <p className="mt-2 text-sm text-cream-400">
            {isApiError(previewQuery.error)
              ? previewQuery.error.message
              : 'This invite link could not be checked.'}
          </p>
        </Panel>
      </div>
    );
  }

  const preview = previewQuery.data;
  return (
    <div className="animate-fade-up" data-testid="room-invite-page">
      <Link
        to="/rooms"
        className="inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
      </Link>
      <Panel className="mt-4 max-w-2xl p-6 sm:p-8">
        <span className="inline-flex size-11 items-center justify-center rounded-full border border-iris-500/30 bg-iris-500/10 text-iris-300">
          <Link2 className="size-5" aria-hidden="true" />
        </span>
        {!preview.valid || !preview.room ? (
          <>
            <h1 className="mt-4 text-2xl text-cream-50">This invite cannot be used</h1>
            <p className="mt-2 text-sm text-cream-400" data-testid="room-invite-invalid">
              {preview.reason ?? 'This invite link is not valid.'}
            </p>
            <Link to="/rooms" className="mt-5 inline-block">
              <Button variant="secondary">Go to rooms</Button>
            </Link>
          </>
        ) : (
          <>
            <p className="mt-4 text-xs font-medium tracking-[0.12em] text-iris-300 uppercase">
              Room invitation
            </p>
            <h1 className="mt-1 text-3xl text-cream-50">{preview.room.name}</h1>
            <p className="mt-2 text-sm leading-relaxed text-cream-400">
              {preview.room.description || 'No description yet.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone="neutral">{visibilityLabel(preview.room.visibility)}</Badge>
              {preview.room.category ? <Badge tone="neutral">{preview.room.category}</Badge> : null}
              <Badge tone="neutral">
                {preview.room.memberCount} / {preview.room.capacity} members
              </Badge>
            </div>
            <p className="mt-4 text-sm text-cream-400">
              {preview.inviter ? (
                <>
                  <strong className="text-cream-200">{preview.inviter.displayName}</strong> invited
                  you.
                </>
              ) : (
                'You were invited.'
              )}{' '}
              {preview.expiresAt ? `Link valid until ${formatDateTime(preview.expiresAt)}.` : ''}
              {preview.remainingUses !== null ? ` ${preview.remainingUses} uses left.` : ''}
            </p>
            <div className="mt-6">
              <Button
                leftIcon={<UserPlus className="size-4" aria-hidden="true" />}
                loading={accept.isPending}
                onClick={() => accept.mutate()}
                data-testid="invite-accept"
              >
                Join {preview.room.name}
              </Button>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
