import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, MonitorSmartphone, ShieldCheck } from 'lucide-react';
import type { SessionSummary } from '@kismet/shared';
import { Badge, Button, EmptyState, ErrorState, LoadingState, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../../lib/api';

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    date,
  );
}

/** Devices currently signed in to this account, with per-session and bulk sign-out. */
export function SessionsSettings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['sessions'],
    queryFn: () => apiRequest<{ sessions: SessionSummary[] }>('/api/v1/me/sessions'),
    retry: false,
  });

  const revokeOne = useMutation({
    mutationFn: (sessionId: string) =>
      apiRequest<{ revoked: true }>(`/api/v1/me/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast({ title: 'Device signed out', variant: 'success' });
    },
    onError: (error) => {
      setActionError(isApiError(error) ? error.message : 'Could not sign out that device.');
    },
  });

  const revokeAll = useMutation({
    mutationFn: () =>
      apiRequest<{ revoked: number }>('/api/v1/me/sessions/revoke-all', { method: 'POST' }),
    onSuccess: async (result) => {
      setActionError(null);
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
      toast({
        title: 'Other devices signed out',
        description:
          result.revoked === 1
            ? '1 session was revoked.'
            : `${result.revoked} sessions were revoked.`,
        variant: 'success',
      });
    },
    onError: (error) => {
      setActionError(isApiError(error) ? error.message : 'Could not sign out other devices.');
    },
  });

  const sessions = query.data?.sessions ?? [];
  const otherSessions = sessions.filter((session) => !session.current);
  const busy = revokeOne.isPending || revokeAll.isPending;

  return (
    <div className="space-y-6">
      <Panel className="p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xl">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="size-4 text-iris-300" aria-hidden="true" />
              <h2 className="text-xl text-cream-50">Active sessions</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-cream-400">
              These devices are signed in to your account right now. If you see a device you do not
              recognise, sign it out and change your password.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => revokeAll.mutate()}
            loading={revokeAll.isPending}
            disabled={busy || otherSessions.length === 0}
            leftIcon={<ShieldCheck className="size-3.5" aria-hidden="true" />}
          >
            Sign out all other devices
          </Button>
        </div>
      </Panel>

      {actionError ? (
        <p
          role="alert"
          className="rounded-md border border-danger-500/30 bg-danger-500/10 px-4 py-3 text-sm text-danger-300"
        >
          {actionError}
        </p>
      ) : null}

      {query.isPending ? (
        <LoadingState label="Loading your sessions…" />
      ) : query.isError ? (
        <ErrorState
          title="Could not load your sessions"
          description="Check your connection and try again."
          onRetry={() => void query.refetch()}
        />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No active sessions"
          description="You are not signed in on any device. Sign in again to see your sessions here."
        />
      ) : (
        <ul className="space-y-3">
          {sessions.map((session) => (
            <li key={session.id}>
              <Panel className="p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-sans text-sm font-semibold tracking-normal text-cream-100">
                        {session.deviceLabel}
                      </h3>
                      {session.current ? <Badge tone="tide">This device</Badge> : null}
                    </div>
                    {session.userAgent ? (
                      <p className="mt-1 truncate text-xs text-cream-500" title={session.userAgent}>
                        {session.userAgent.length > 90
                          ? `${session.userAgent.slice(0, 90)}…`
                          : session.userAgent}
                      </p>
                    ) : null}
                    <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs text-cream-400 sm:grid-cols-3">
                      <div>
                        <dt className="text-cream-500">Last active</dt>
                        <dd className="mt-0.5 text-cream-200">
                          {formatDateTime(session.lastSeenAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-cream-500">Signed in</dt>
                        <dd className="mt-0.5 text-cream-200">
                          {formatDateTime(session.createdAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-cream-500">Expires</dt>
                        <dd className="mt-0.5 text-cream-200">
                          {formatDateTime(session.expiresAt)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0"
                    disabled={session.current || busy}
                    title={
                      session.current
                        ? 'This is your current session. Use Log out in the top bar to end it.'
                        : `Sign out ${session.deviceLabel}`
                    }
                    onClick={() => revokeOne.mutate(session.id)}
                    leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
                  >
                    {session.current ? 'Current session' : 'Sign out'}
                  </Button>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-cream-500">
        Sessions expire automatically after a period of inactivity. Signing out here revokes the
        session immediately on the server.
      </p>
    </div>
  );
}
