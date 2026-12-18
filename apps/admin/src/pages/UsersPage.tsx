import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Search, Users as UsersIcon } from 'lucide-react';
import type {
  AdminRestrictionHistoryItem,
  AdminUserDetail,
  AdminUserListItem,
} from '@kismet/shared';
import {
  Avatar,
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
import {
  formatDate,
  formatDateTime,
  humanize,
  restrictionTone,
  shortId,
  statusTone,
  summarizeMetadata,
} from '../lib/format';
import { Link } from '../lib/router';
import { DetailRow, PageHeader, QueryError } from '../components/layout';
import { ReasonDialog } from '../components/dialogs';

const ROLES = ['member', 'moderator', 'admin', 'super_admin'];
const USER_STATUSES = ['active', 'suspended', 'banned', 'deactivated', 'pending'];

export function UsersPage() {
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');

  const filters = {
    q: appliedSearch || undefined,
    role: role || undefined,
    status: status || undefined,
    limit: 100,
  };
  const usersQuery = useQuery({
    queryKey: ['admin', 'users', 'list', filters],
    queryFn: ({ signal }) =>
      adminRequest<{ users: AdminUserListItem[] }>(`/users${queryString(filters)}`, { signal }),
  });

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
  };

  return (
    <>
      <PageHeader
        eyebrow="User management"
        title="Users"
        description="Search member and staff accounts, review profile details, active restrictions, case history, and related audit entries. Changes are limited to API-supported moderation actions."
      />

      <Panel className="p-4">
        <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Input
            id="user-search"
            label="Search users"
            leadingIcon={<Search className="size-4" aria-hidden="true" />}
            placeholder="Username, display name, or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            id="user-role-filter"
            label="Role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="">Any role</option>
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <Select
            id="user-status-filter"
            label="Account status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Any status</option>
            {USER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <div className="flex items-end gap-2">
            <Button type="submit" fullWidth>
              Search
            </Button>
            {appliedSearch || role || status ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearch('');
                  setAppliedSearch('');
                  setRole('');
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
        {usersQuery.isPending ? (
          <LoadingState label="Loading users…" />
        ) : usersQuery.isError ? (
          <QueryError error={usersQuery.error} onRetry={() => void usersQuery.refetch()} />
        ) : usersQuery.data.users.length === 0 ? (
          <EmptyState
            icon={<UsersIcon className="size-5" aria-hidden="true" />}
            title="No users match this search"
            description="Try a different username, email, role, or status."
          />
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-sm">
                <caption className="sr-only">User accounts</caption>
                <thead className="border-b border-white/10 bg-white/[0.02] text-2xs tracking-[0.08em] text-cream-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      User
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Email
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Role
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Active restrictions
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Open cases
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Created
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Last active
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {usersQuery.data.users.map((user) => (
                    <tr key={user.id} className="align-middle hover:bg-white/[0.025]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar
                            name={user.displayName ?? user.username}
                            size="sm"
                            src={user.avatarUrl}
                          />
                          <div>
                            <Link
                              to={`/users/${user.id}`}
                              className="font-medium text-cream-50 underline-offset-4 hover:text-ember-300 hover:underline"
                            >
                              {user.displayName ?? user.username}
                            </Link>
                            <p className="text-xs text-cream-500">@{user.username}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-cream-300">{user.email}</td>
                      <td className="px-4 py-3">
                        <Badge tone={user.role === 'member' ? 'neutral' : 'ember'}>
                          {humanize(user.role)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(user.status)}>{humanize(user.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {user.activeRestrictions > 0 ? (
                          <Badge tone="warning">{user.activeRestrictions} active</Badge>
                        ) : (
                          <span className="text-cream-500">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-cream-200">{user.openCases}</td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDate(user.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(user.lastActiveAt)}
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

function LiftDialog({
  restriction,
  onClose,
  onDone,
}: {
  restriction: AdminRestrictionHistoryItem | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const mutation = useMutation({
    mutationFn: (reason: string) =>
      adminRequest(`/restrictions/${restriction?.id}/lift`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      toast({
        title: 'Restriction lifted',
        description: 'The action was recorded in the audit log.',
        variant: 'success',
      });
      onClose();
      onDone();
    },
  });
  return (
    <ReasonDialog
      open={restriction !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Lift this restriction"
      description={`This restores access for this account (${humanize(restriction?.type)}). The reason is recorded in the audit log.`}
      label="Reason for lifting"
      confirmLabel="Lift restriction"
      loading={mutation.isPending}
      error={mutation.isError ? errorMessage(mutation.error) : undefined}
      onSubmit={(reason) => mutation.mutate(reason)}
    />
  );
}

export function UserDetailPage({ userId }: { userId: string }) {
  const { can } = useAuth();
  const canWrite = can('moderation:write');
  const queryClient = useQueryClient();
  const [liftTarget, setLiftTarget] = useState<AdminRestrictionHistoryItem | null>(null);

  const detailQuery = useQuery({
    queryKey: ['admin', 'users', 'detail', userId],
    queryFn: ({ signal }) => adminRequest<AdminUserDetail>(`/users/${userId}`, { signal }),
  });

  if (detailQuery.isPending) return <LoadingState label="Loading user…" className="mt-8" />;
  if (detailQuery.isError) {
    return (
      <>
        <Link to="/users" className="text-sm text-cream-400 hover:text-cream-100">
          ← Back to users
        </Link>
        <QueryError error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      </>
    );
  }

  const { user, profile, restrictions, cases, audits, activeSessions } = detailQuery.data;
  const displayName = profile?.displayName ?? user.username;

  const handleLifted = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'cases'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
  };

  return (
    <>
      <Link
        to="/users"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to users
      </Link>

      <PageHeader
        eyebrow={`User ${shortId(user.id)}`}
        title={displayName}
        description={`@${user.username} · ${user.email}`}
        actions={
          <>
            <Badge tone={user.role === 'member' ? 'neutral' : 'ember'}>{humanize(user.role)}</Badge>
            <Badge tone={statusTone(user.status)}>{humanize(user.status)}</Badge>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Profile
            </h2>
            {profile ? (
              <>
                <div className="mt-4 flex items-start gap-4">
                  <Avatar name={displayName} src={profile.avatarUrl} size="lg" />
                  <div className="min-w-0">
                    <p className="text-lg text-cream-50">{profile.displayName}</p>
                    <p className="text-sm text-cream-400">@{user.username}</p>
                    <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-cream-300">
                      {profile.bio || 'No bio written.'}
                    </p>
                  </div>
                </div>
                <dl className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                  <DetailRow label="Location">
                    {[profile.city, profile.countryCode].filter(Boolean).join(', ') || 'Not set'}
                  </DetailRow>
                  <DetailRow label="Timezone">{profile.timezone ?? 'Not set'}</DetailRow>
                  <DetailRow label="Visibility">{humanize(profile.visibility)}</DetailRow>
                  <DetailRow label="Discoverable">{profile.discoverable ? 'Yes' : 'No'}</DetailRow>
                  <DetailRow label="Profile created">{formatDate(profile.createdAt)}</DetailRow>
                </dl>
              </>
            ) : (
              <p className="mt-3 text-sm text-cream-500">This account has no profile yet.</p>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Restrictions ({restrictions.length})
            </h2>
            {restrictions.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">
                No restrictions have been applied to this account.
              </p>
            ) : (
              <ul className="mt-4 space-y-3">
                {restrictions.map((restriction) => (
                  <li
                    key={restriction.id}
                    className="rounded-md border border-white/10 bg-ink-900/50 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={restrictionTone(restriction.type)}>
                          {humanize(restriction.type)}
                        </Badge>
                        <Badge tone={statusTone(restriction.historyStatus)}>
                          {humanize(restriction.historyStatus)}
                        </Badge>
                      </div>
                      <span className="text-xs text-cream-500">
                        {restriction.issuedByUsername
                          ? `Issued by @${restriction.issuedByUsername}`
                          : 'Issued by system'}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-cream-200">{restriction.reason}</p>
                    {restriction.scopes.length > 0 ? (
                      <p className="mt-1 text-xs text-cream-500">
                        Scopes: {restriction.scopes.map(humanize).join(', ')}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-cream-500">
                      Started {formatDateTime(restriction.startsAt)}
                      {restriction.expiresAt
                        ? ` · Expires ${formatDateTime(restriction.expiresAt)}`
                        : ' · No expiry'}
                      {restriction.liftedAt
                        ? ` · Lifted ${formatDateTime(restriction.liftedAt)}`
                        : ''}
                    </p>
                    {canWrite && restriction.historyStatus === 'active' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-3"
                        onClick={() => setLiftTarget(restriction)}
                      >
                        Lift restriction…
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Cases as subject ({cases.length})
            </h2>
            {cases.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">
                This account has not been the subject of a case.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-white/5">
                {cases.map((item) => (
                  <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/cases/${item.id}`}
                        className="text-sm font-medium text-cream-100 hover:text-ember-300 hover:underline"
                      >
                        {item.summary}
                      </Link>
                      <div className="flex items-center gap-2">
                        <Badge tone={statusTone(item.priority)}>{humanize(item.priority)}</Badge>
                        <Badge tone={statusTone(item.status)}>{humanize(item.status)}</Badge>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-cream-500">
                      Opened {formatDateTime(item.openedAt)} · {item.reportCount} report
                      {item.reportCount === 1 ? '' : 's'} ·{' '}
                      {item.categories.map(humanize).join(', ') || 'Uncategorised'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Audit history ({audits.length})
            </h2>
            {audits.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">
                No audit entries are linked to this account.
              </p>
            ) : (
              <ol className="mt-4 space-y-3">
                {audits.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-md border border-white/10 bg-ink-900/50 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-cream-200">{entry.action}</span>
                      <span className="text-2xs text-cream-500">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-cream-400">
                      {entry.actorUsername ? `@${entry.actorUsername}` : 'System'}
                      {entry.actorRole ? ` (${humanize(entry.actorRole)})` : ''}
                      {entry.entityType
                        ? ` · ${humanize(entry.entityType)} ${shortId(entry.entityId)}`
                        : ''}
                    </p>
                    <p className="mt-1 font-mono text-2xs break-words text-cream-500">
                      {summarizeMetadata(entry.metadata)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        <div className="space-y-5 xl:col-span-4">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Account
            </h2>
            <dl className="mt-2">
              <DetailRow label="User ID">
                <span className="font-mono text-xs">{user.id}</span>
              </DetailRow>
              <DetailRow label="Email verified">
                {user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : 'Not verified'}
              </DetailRow>
              <DetailRow label="Date of birth">{formatDate(user.dateOfBirth)}</DetailRow>
              <DetailRow label="Age assurance">{humanize(user.ageAssuranceStatus)}</DetailRow>
              <DetailRow label="Created">{formatDateTime(user.createdAt)}</DetailRow>
              <DetailRow label="Last active">{formatDateTime(user.lastActiveAt)}</DetailRow>
              <DetailRow label="Active sessions">{activeSessions}</DetailRow>
              <DetailRow label="Terms version">{user.termsVersion ?? '—'}</DetailRow>
              <DetailRow label="Age policy version">{user.agePolicyVersion ?? '—'}</DetailRow>
            </dl>
            <p className="mt-4 rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs leading-relaxed text-cream-500">
              Role and account-status changes are not supported by this console. Supported account
              actions are moderation restrictions, lifts, and appeals, each with a reason and audit
              entry.
            </p>
            {cases.length > 0 ? (
              <Link
                to="/appeals"
                className="mt-3 inline-flex text-xs text-ember-300 hover:underline"
              >
                Review appeals workspace →
              </Link>
            ) : null}
          </Panel>
        </div>
      </div>

      <LiftDialog
        restriction={liftTarget}
        onClose={() => setLiftTarget(null)}
        onDone={handleLifted}
      />
    </>
  );
}
