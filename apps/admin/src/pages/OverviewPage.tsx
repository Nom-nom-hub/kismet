import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  CalendarDays,
  DoorOpen,
  FileSearch,
  MessageSquareWarning,
  PhoneCall,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import type { AdminMetrics, ModerationCaseListItem, SafetyAppeal } from '@kismet/shared';
import { Badge, EmptyState, LoadingState, Panel } from '@kismet/ui';
import { adminRequest, queryString } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, humanize, statusTone } from '../lib/format';
import { Link } from '../lib/router';
import { DetailRow, PageHeader, QueryError } from '../components/layout';

function MetricCard({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: number | string;
  detail?: string;
  icon: ReactNode;
}) {
  return (
    <Panel className="p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-2xs font-semibold tracking-[0.1em] text-cream-500 uppercase">{label}</p>
        <span className="inline-flex size-8 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-cream-400">
          {icon}
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-[-0.03em] text-cream-50 tabular-nums">
        {value.toLocaleString('en-US')}
      </p>
      {detail ? <p className="mt-1 text-xs text-cream-500">{detail}</p> : null}
    </Panel>
  );
}

function HealthPanel({ metrics }: { metrics: AdminMetrics }) {
  const { health } = metrics;
  return (
    <Panel className="p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-2xs font-semibold tracking-[0.1em] text-cream-500 uppercase">
            Service health
          </p>
          <h2 className="mt-1 text-xl text-cream-50">Live checks from the API</h2>
        </div>
        <Badge tone={health.status === 'ok' ? 'tide' : 'warning'}>
          {health.status === 'ok' ? 'All checks ok' : 'Degraded'}
        </Badge>
      </div>

      <dl className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        <DetailRow label="Database">
          <span className="inline-flex items-center gap-2">
            <Badge tone={health.checks.database.status === 'ok' ? 'tide' : 'danger'}>
              {health.checks.database.status}
            </Badge>
            <span className="text-xs text-cream-500">{health.checks.database.latencyMs} ms</span>
          </span>
        </DetailRow>
        <DetailRow label="Redis">
          <span className="inline-flex items-center gap-2">
            <Badge
              tone={
                health.checks.redis.status === 'ok'
                  ? 'tide'
                  : health.checks.redis.status === 'fail'
                    ? 'danger'
                    : 'neutral'
              }
            >
              {health.checks.redis.status}
            </Badge>
            <span className="text-xs text-cream-500">
              {health.checks.redis.status === 'skipped'
                ? 'Not configured in this environment'
                : `${health.checks.redis.latencyMs} ms`}
            </span>
          </span>
        </DetailRow>
        <DetailRow label="Service">
          {health.service.name} · v{health.service.version} · {health.service.environment}
        </DetailRow>
        <DetailRow label="Uptime">{formatUptime(health.service.uptimeSeconds)}</DetailRow>
        <DetailRow label="Checked at">{formatDateTime(health.service.timestamp)}</DetailRow>
        <DetailRow label="Age assurance">
          {health.configuration.ageAssuranceProvider === 'none'
            ? 'Self-declaration only (no provider configured)'
            : health.configuration.ageAssuranceProvider}
        </DetailRow>
        <DetailRow label="LiveKit">
          {health.configuration.liveKitEnabled ? 'Enabled' : 'Not configured'}
        </DetailRow>
        <DetailRow label="Redis configured">
          {health.configuration.redisConfigured ? 'Yes' : 'No'}
        </DetailRow>
      </dl>
    </Panel>
  );
}

function formatUptime(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds % 60}s`;
}

function AdminOverview() {
  const metrics = useQuery({
    queryKey: ['admin', 'metrics'],
    queryFn: ({ signal }) => adminRequest<AdminMetrics>('/metrics', { signal }),
    refetchInterval: 30_000,
  });

  if (metrics.isPending) return <LoadingState label="Loading platform metrics…" className="mt-8" />;
  if (metrics.isError)
    return <QueryError error={metrics.error} onRetry={() => void metrics.refetch()} />;
  const { counts } = metrics.data;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard
          label="Users"
          value={counts.users.total}
          detail={`${counts.users.active} active · ${counts.users.suspended} suspended · ${counts.users.newLast7Days} new in 7 days`}
          icon={<Users className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Active sessions"
          value={counts.activeSessions}
          detail="Member sessions not revoked or expired"
          icon={<UserCheck className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Matches"
          value={counts.matches.total}
          detail={`${counts.matches.active} active`}
          icon={<Activity className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Calls"
          value={counts.calls.total}
          detail={`${counts.calls.active} ringing or accepted`}
          icon={<PhoneCall className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Active restrictions"
          value={counts.activeRestrictions}
          detail="Not lifted, started, and not expired"
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Rooms"
          value={counts.rooms.total}
          detail={`${counts.rooms.live} live · ${counts.rooms.scheduled} scheduled`}
          icon={<DoorOpen className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Events"
          value={counts.events.total}
          detail={`${counts.events.upcoming} upcoming`}
          icon={<CalendarDays className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Reports"
          value={counts.reports.total}
          detail={`${counts.reports.open} open`}
          icon={<MessageSquareWarning className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Cases"
          value={counts.cases.total}
          detail={`${counts.cases.open} open`}
          icon={<FileSearch className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Appeals backlog"
          value={counts.appealsBacklog}
          detail="Submitted or under review"
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
      </div>
      <HealthPanel metrics={metrics.data} />
    </div>
  );
}

function ModeratorOverview() {
  const { user } = useAuth();
  const cases = useQuery({
    queryKey: ['admin', 'cases', 'overview'],
    queryFn: ({ signal }) =>
      adminRequest<{ cases: ModerationCaseListItem[] }>(`/cases${queryString({ limit: 100 })}`, {
        signal,
      }),
    refetchInterval: 30_000,
  });
  const appeals = useQuery({
    queryKey: ['admin', 'appeals', 'overview'],
    queryFn: ({ signal }) =>
      adminRequest<{ appeals: SafetyAppeal[] }>(`/appeals${queryString({ limit: 100 })}`, {
        signal,
      }),
    refetchInterval: 30_000,
  });

  if (cases.isPending || appeals.isPending) {
    return <LoadingState label="Loading your queues…" className="mt-8" />;
  }
  if (cases.isError) return <QueryError error={cases.error} onRetry={() => void cases.refetch()} />;
  if (appeals.isError) {
    return <QueryError error={appeals.error} onRetry={() => void appeals.refetch()} />;
  }

  const caseList = cases.data.cases;
  const openCases = caseList.filter((item) => item.status !== 'closed');
  const mine = caseList.filter(
    (item) => item.assignedModeratorId === user?.id && item.status !== 'closed',
  );
  const backlog = appeals.data.appeals.filter(
    (item) => item.status === 'submitted' || item.status === 'under_review',
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Open cases"
          value={openCases.length}
          detail="Across the full case queue"
          icon={<FileSearch className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Assigned to me"
          value={mine.length}
          detail="Open cases assigned to your account"
          icon={<UserCheck className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Appeals backlog"
          value={backlog.length}
          detail="Submitted or under review"
          icon={<ShieldCheck className="size-4" aria-hidden="true" />}
        />
        <MetricCard
          label="Closed cases"
          value={caseList.filter((item) => item.status === 'closed').length}
          detail="Visible in the recent queue"
          icon={<Activity className="size-4" aria-hidden="true" />}
        />
      </div>

      <Panel className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Priority queue
            </h2>
            <p className="mt-1 text-xs text-cream-400">
              The highest-priority open cases. Assign one to yourself to start working it.
            </p>
          </div>
          <Link to="/cases" className="text-xs font-medium text-ember-300 hover:text-ember-200">
            View all cases →
          </Link>
        </div>
        {openCases.length === 0 ? (
          <EmptyState
            className="mt-4"
            title="No open cases"
            description="The queue is clear right now. New reports will appear here automatically."
          />
        ) : (
          <ul className="mt-4 divide-y divide-white/5">
            {openCases.slice(0, 6).map((item) => (
              <li key={item.id}>
                <Link
                  to={`/cases/${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md px-2 py-3 hover:bg-white/[0.03]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-cream-100">
                      {item.summary}
                    </span>
                    <span className="mt-0.5 block text-xs text-cream-500">
                      {item.subjectUsername ? `@${item.subjectUsername}` : 'No subject account'} ·{' '}
                      {item.categories.map(humanize).join(', ') || 'Uncategorised'} ·{' '}
                      {item.reportCount} report{item.reportCount === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge tone={statusTone(item.priority)}>{humanize(item.priority)}</Badge>
                    <Badge tone={statusTone(item.status)}>{humanize(item.status)}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="rounded-md border border-white/10 bg-white/[0.02] p-4 text-xs leading-relaxed text-cream-500">
        Platform metrics and service health are available to admins. Your current role (
        {humanize(user?.role)}) can work cases, appeals, user history, and the audit log.
      </div>
    </div>
  );
}

export function OverviewPage() {
  const { user, can } = useAuth();
  return (
    <>
      <PageHeader
        eyebrow={`Signed in as ${humanize(user?.role)}`}
        title={`Welcome back, ${user?.username ?? 'staff'}`}
        description={
          can('metrics:read')
            ? 'Real figures from the Kismet database and running API, plus current service health.'
            : 'Your moderation queues at a glance. Use the navigation to work cases, appeals, and user records.'
        }
      />
      {can('metrics:read') ? <AdminOverview /> : <ModeratorOverview />}
    </>
  );
}
