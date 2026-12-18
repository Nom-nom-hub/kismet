import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, ShieldBan, ShieldCheck, UserMinus } from 'lucide-react';
import type {
  ActiveRestriction,
  BlockedUser,
  SafetyAppeal,
  SafetyOverviewResponse,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  Select,
  useToast,
} from '@kismet/ui';
import { apiRequest, fieldErrors, isApiError } from '../lib/api';

const RESTRICTION_LABELS: Record<string, string> = {
  warning: 'Warning',
  feature_restriction: 'Feature limit',
  suspension: 'Suspension',
  ban: 'Ban',
};

const APPEAL_STATUS_TONES: Record<string, 'neutral' | 'warning' | 'danger' | 'tide'> = {
  submitted: 'warning',
  under_review: 'tide',
  upheld: 'danger',
  overturned: 'tide',
  withdrawn: 'neutral',
};

function formatDate(iso: string | null): string {
  if (!iso) return 'No expiry (until lifted)';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function restrictionSummary(restriction: ActiveRestriction): string {
  const scopeText =
    restriction.type === 'feature_restriction'
      ? ` Limits: ${restriction.scopes.length > 0 ? restriction.scopes.join(', ') : 'all features'}.`
      : '';
  return `${RESTRICTION_LABELS[restriction.type] ?? restriction.type}.${scopeText} ${restriction.reason}`;
}

/** Member-facing safety centre: restrictions, appeals, blocks, age assurance and reports. */
export function SafetyCentre() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [appealReason, setAppealReason] = useState('');
  const [appealRestrictionId, setAppealRestrictionId] = useState('');
  const [birthday, setBirthday] = useState('');
  const [appealError, setAppealError] = useState<string | null>(null);
  const [birthdayError, setBirthdayError] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['safety-overview'],
    queryFn: () => apiRequest<SafetyOverviewResponse>('/api/v1/me/safety'),
  });
  const blocksQuery = useQuery({
    queryKey: ['blocks'],
    queryFn: () => apiRequest<{ blocked: BlockedUser[] }>('/api/v1/blocks'),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['safety-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['blocks'] });
    void queryClient.invalidateQueries({ queryKey: ['discover-people'] });
  };

  const birthdayMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/v1/me/age-assurance/birthday', {
        method: 'POST',
        body: { dateOfBirth: birthday },
      }),
    onSuccess: () => {
      setBirthdayError(null);
      toast({
        title: 'Date of birth saved',
        description: 'Saved as self-declared.',
        variant: 'success',
      });
      invalidate();
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setBirthdayError(fields.dateOfBirth ?? (isApiError(error) ? error.message : 'Try again.'));
    },
  });

  const ageStartMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ configured: boolean; status: string }>('/api/v1/me/age-assurance/start', {
        method: 'POST',
        body: { consent: true },
      }),
    onSuccess: (result) => {
      toast({
        title: result.configured ? 'Age check complete' : 'Age assurance is not configured',
        description: result.configured
          ? 'Your check was recorded with the configured adapter.'
          : 'No provider is configured. Nothing was verified.',
        variant: result.configured ? 'success' : 'warning',
      });
      invalidate();
    },
    onError: (error) => {
      toast({
        title: 'Age check failed',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const unblockMutation = useMutation({
    mutationFn: (userId: string) => apiRequest(`/api/v1/blocks/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast({ title: 'Member unblocked', variant: 'success' });
      invalidate();
    },
    onError: (error) => {
      toast({
        title: 'Could not unblock',
        description: isApiError(error) ? error.message : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const appealMutation = useMutation({
    mutationFn: () =>
      apiRequest<SafetyAppeal>('/api/v1/appeals', {
        method: 'POST',
        body: {
          reason: appealReason.trim(),
          ...(appealRestrictionId ? { restrictionId: appealRestrictionId } : {}),
        },
      }),
    onSuccess: () => {
      setAppealReason('');
      setAppealRestrictionId('');
      setAppealError(null);
      toast({
        title: 'Appeal submitted',
        description: 'A moderator will review it. You can follow the status here.',
        variant: 'success',
      });
      invalidate();
    },
    onError: (error) => {
      const fields = fieldErrors(error);
      setAppealError(fields.reason ?? (isApiError(error) ? error.message : 'Try again.'));
    },
  });

  if (overviewQuery.isPending) return <LoadingState label="Loading safety centre…" />;
  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <ErrorState
        title="We could not load the safety centre"
        description={isApiError(overviewQuery.error) ? overviewQuery.error.message : 'Try again.'}
        onRetry={() => void overviewQuery.refetch()}
      />
    );
  }

  const data = overviewQuery.data;
  const age = data.ageAssurance;
  const blocked = blocksQuery.data?.blocked ?? [];
  const appealable = data.restrictions.filter((item) => item.type !== 'warning');
  const openAppeals = data.appeals.filter(
    (appeal) => appeal.status === 'submitted' || appeal.status === 'under_review',
  ).length;
  const canAppeal = appealable.length > 0 || openAppeals === 0;
  const verified = age.status === 'provider_verified';

  return (
    <div className="animate-fade-up" data-testid="safety-centre">
      <div>
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Trust and safety
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Safety centre</h1>
        <p className="mt-2 max-w-2xl text-sm text-cream-400">
          See restrictions on your account, appeal a decision, manage blocked members and check your
          age-assurance status. Reports are reviewed by a moderator.
        </p>
      </div>

      {data.restrictions.length > 0 ? (
        <Panel className="mt-6 border-warning-500/30 p-5 sm:p-6" data-testid="safety-restrictions">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning-300" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-lg text-cream-50">Active restrictions on your account</h2>
              <ul className="mt-3 space-y-3">
                {data.restrictions.map((restriction) => (
                  <li
                    key={restriction.id}
                    className="rounded-md border border-white/10 bg-ink-900/60 p-3"
                    data-testid="safety-restriction-item"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={restriction.type === 'warning' ? 'warning' : 'danger'}>
                        {RESTRICTION_LABELS[restriction.type] ?? restriction.type}
                      </Badge>
                      <span className="text-xs text-cream-500">
                        Ends: {formatDate(restriction.expiresAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-cream-200">{restrictionSummary(restriction)}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Panel>
      ) : (
        <Panel className="mt-6 p-5 sm:p-6" data-testid="safety-no-restrictions">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-tide-300" aria-hidden="true" />
            <div>
              <h2 className="text-lg text-cream-50">No active restrictions</h2>
              <p className="mt-1 text-sm text-cream-400">
                Your account is in good standing. If a restriction is added, it appears here with
                its reason and expiry.
              </p>
            </div>
          </div>
        </Panel>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <Panel className="p-5 sm:p-6" data-testid="safety-age-assurance">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg text-cream-50">Age assurance</h2>
            <Badge tone={verified ? 'tide' : age.provider.configured ? 'iris' : 'warning'}>
              {verified
                ? 'Provider verified'
                : age.status === 'self_declared'
                  ? 'Self-declared'
                  : age.status}
            </Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-cream-400">{age.provider.notice}</p>
          <dl className="mt-4 grid gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-cream-500">Provider</dt>
              <dd className="text-cream-200">
                {age.provider.configured ? age.provider.name : 'Not configured'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-cream-500">Date of birth</dt>
              <dd className="text-cream-200">{age.dateOfBirth ?? 'Not set'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-cream-500">Assurance date</dt>
              <dd className="text-cream-200">
                {age.ageAssuredAt ? formatDate(age.ageAssuredAt) : 'Not verified'}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-cream-500">Age policy</dt>
              <dd className="text-cream-200">{age.agePolicyVersion}</dd>
            </div>
          </dl>

          {!age.provider.configured ? (
            <p
              className="mt-4 rounded-md border border-warning-500/30 bg-warning-500/10 px-3 py-2 text-xs text-warning-200"
              data-testid="age-provider-unconfigured"
            >
              Honest state: age assurance is not configured. Kismet will not claim your age is
              verified and does not use camera or microphone data to estimate age.
            </p>
          ) : null}

          <form
            className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end"
            onSubmit={(event) => {
              event.preventDefault();
              birthdayMutation.mutate();
            }}
          >
            <div className="flex-1">
              <label htmlFor="safety-birthday" className="mb-1 block text-xs text-cream-400">
                Self-declared date of birth (18+)
              </label>
              <input
                id="safety-birthday"
                data-testid="safety-birthday"
                type="date"
                value={birthday}
                onChange={(event) => setBirthday(event.target.value)}
                className="h-10 w-full rounded-md border border-white/10 bg-ink-900 px-3 text-sm text-cream-100"
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              loading={birthdayMutation.isPending}
              data-testid="safety-birthday-save"
            >
              Save date of birth
            </Button>
          </form>
          {birthdayError ? (
            <p role="alert" className="mt-2 text-sm text-danger-300">
              {birthdayError}
            </p>
          ) : null}

          {age.provider.configured ? (
            <Button
              className="mt-4"
              size="sm"
              loading={ageStartMutation.isPending}
              onClick={() => ageStartMutation.mutate()}
              data-testid="safety-age-start"
            >
              {age.provider.mode === 'test' ? 'Run test age check' : 'Start age check'}
            </Button>
          ) : null}

          {age.checks.length > 0 ? (
            <div className="mt-4">
              <h3 className="text-xs font-medium tracking-wide text-cream-500 uppercase">
                Check history
              </h3>
              <ul className="mt-2 space-y-1 text-xs text-cream-400">
                {age.checks.slice(0, 3).map((check) => (
                  <li key={check.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {check.provider} · {check.status}
                      {check.assuranceLevel ? ` (${check.assuranceLevel})` : ''}
                    </span>
                    <span>{formatDate(check.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="mt-4 text-xs leading-relaxed text-cream-500">
            A real provider must verify that you are 18 or older, return a signed result and a
            reference, and keep any identity documents on its own systems. Kismet stores only the
            provider name, status, assurance level, reference and timestamp. No automated age
            detection runs on video or audio.
          </p>
        </Panel>

        <Panel className="p-5 sm:p-6" data-testid="safety-blocked">
          <div className="flex items-center gap-2">
            <ShieldBan className="size-5 text-ember-400" aria-hidden="true" />
            <h2 className="text-lg text-cream-50">Blocked members</h2>
          </div>
          <p className="mt-2 text-sm text-cream-400">
            Blocked members cannot match with you, call you, message you, invite you or see you in
            discovery.
          </p>
          {blocksQuery.isPending ? (
            <p className="mt-4 text-sm text-cream-500">Loading blocked members…</p>
          ) : blocked.length === 0 ? (
            <EmptyState
              icon={<ShieldBan className="size-5" aria-hidden="true" />}
              title="You have not blocked anyone"
              description="Use Block on a profile, call, room, conversation or discovery card."
            />
          ) : (
            <ul className="mt-4 space-y-2" data-testid="safety-blocked-list">
              {blocked.map((entry) => (
                <li
                  key={entry.user.id}
                  className="flex items-center gap-3 rounded-md border border-white/10 bg-ink-900/60 p-3"
                  data-testid={`blocked-${entry.user.username}`}
                >
                  <Avatar
                    name={entry.user.displayName}
                    src={entry.user.avatarUrl ?? undefined}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-cream-100">{entry.user.displayName}</p>
                    <p className="truncate text-xs text-cream-500">@{entry.user.username}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={unblockMutation.isPending}
                    onClick={() => unblockMutation.mutate(entry.user.id)}
                    leftIcon={<UserMinus className="size-3.5" aria-hidden="true" />}
                    data-testid={`unblock-${entry.user.username}`}
                  >
                    Unblock
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel className="mt-6 p-5 sm:p-6" data-testid="safety-appeals">
        <h2 className="text-lg text-cream-50">Appeals</h2>
        <p className="mt-2 text-sm text-cream-400">
          If your account has a restriction or suspension, you can ask a moderator to review it. You
          can see the status and the decision reason here.
        </p>

        {openAppeals > 0 ? (
          <p className="mt-3 rounded-md border border-tide-500/30 bg-tide-500/10 px-3 py-2 text-sm text-tide-200">
            You have {openAppeals} open {openAppeals === 1 ? 'appeal' : 'appeals'} awaiting review.
          </p>
        ) : null}

        {canAppeal ? (
          <form
            className="mt-4 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              appealMutation.mutate();
            }}
          >
            {appealable.length > 0 ? (
              <Select
                id="appeal-restriction"
                label="Restriction to appeal"
                value={appealRestrictionId}
                onChange={(event) => setAppealRestrictionId(event.target.value)}
                data-testid="appeal-restriction"
              >
                <option value="">Most recent active restriction</option>
                {appealable.map((restriction) => (
                  <option key={restriction.id} value={restriction.id}>
                    {RESTRICTION_LABELS[restriction.type] ?? restriction.type} —{' '}
                    {restriction.reason}
                  </option>
                ))}
              </Select>
            ) : null}
            <div>
              <label htmlFor="appeal-reason" className="mb-1 block text-sm text-cream-300">
                Why should a moderator review this decision?
              </label>
              <textarea
                id="appeal-reason"
                data-testid="appeal-reason"
                rows={3}
                maxLength={2000}
                value={appealReason}
                onChange={(event) => setAppealReason(event.target.value)}
                placeholder="Explain what happened or what information the moderator should consider."
                className="w-full rounded-md border border-white/10 bg-ink-900 px-3 py-2 text-sm text-cream-100 placeholder:text-cream-600 focus:border-ember-500/60 focus:outline-none"
              />
            </div>
            {appealError ? (
              <p role="alert" className="text-sm text-danger-300">
                {appealError}
              </p>
            ) : null}
            <Button type="submit" loading={appealMutation.isPending} data-testid="appeal-submit">
              Submit appeal
            </Button>
          </form>
        ) : null}

        <div className="mt-5">
          <h3 className="text-xs font-medium tracking-wide text-cream-500 uppercase">
            Your appeals
          </h3>
          {data.appeals.length === 0 ? (
            <p className="mt-2 text-sm text-cream-500">No appeals yet.</p>
          ) : (
            <ul className="mt-2 space-y-3" data-testid="safety-appeals-list">
              {data.appeals.map((appeal) => (
                <li
                  key={appeal.id}
                  className="rounded-md border border-white/10 bg-ink-900/60 p-3"
                  data-testid={`appeal-${appeal.status}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={APPEAL_STATUS_TONES[appeal.status] ?? 'neutral'}>
                      {appeal.status.replace('_', ' ')}
                    </Badge>
                    <span className="text-xs text-cream-500">{formatDate(appeal.createdAt)}</span>
                  </div>
                  <p className="mt-2 text-sm text-cream-200">{appeal.reason}</p>
                  {appeal.decisionReason ? (
                    <p className="mt-2 text-xs text-cream-400">
                      Moderator decision: {appeal.decisionReason}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <Panel className="mt-6 p-5 sm:p-6" data-testid="safety-reports">
        <h2 className="text-lg text-cream-50">Your reports</h2>
        <p className="mt-2 text-sm text-cream-400">
          Recent reports you submitted. Reports never include recordings or media scanning.
        </p>
        {data.reports.length === 0 ? (
          <p className="mt-3 text-sm text-cream-500">You have not submitted any reports.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.reports.map((report) => (
              <li
                key={report.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-white/10 bg-ink-900/60 px-3 py-2 text-sm"
                data-testid="safety-report-item"
              >
                <span className="text-cream-200">
                  {report.category.replace('_', ' ')} · {report.contextType.replace('_', ' ')}
                </span>
                <span className="text-xs text-cream-500">
                  {report.status.replace('_', ' ')} · {formatDate(report.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {data.expiredRestrictions.length > 0 ? (
        <Panel className="mt-6 p-5 sm:p-6">
          <h2 className="text-lg text-cream-50">Expired restrictions</h2>
          <ul className="mt-3 space-y-2 text-sm text-cream-400">
            {data.expiredRestrictions.map((restriction) => (
              <li key={restriction.id}>
                {RESTRICTION_LABELS[restriction.type] ?? restriction.type} · expired{' '}
                {formatDate(restriction.expiresAt)} · {restriction.reason}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}
