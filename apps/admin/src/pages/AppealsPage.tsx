import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Gavel, RotateCcw, Scale, ShieldCheck } from 'lucide-react';
import type { AdminAppealDecisionResult, AdminAppealDetail, SafetyAppeal } from '@kismet/shared';
import {
  Badge,
  Button,
  EmptyState,
  LoadingState,
  Panel,
  Select,
  Textarea,
  useToast,
} from '@kismet/ui';
import { adminRequest, errorMessage, queryString } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, humanize, restrictionTone, shortId, statusTone } from '../lib/format';
import { Link } from '../lib/router';
import { DetailRow, PageHeader, QueryError } from '../components/layout';

const APPEAL_STATUSES = ['submitted', 'under_review', 'upheld', 'overturned'];

export function AppealsPage() {
  const { can } = useAuth();
  const canWrite = can('appeals:write');
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [restored, setRestored] = useState<AdminAppealDecisionResult['restored'] | null>(null);
  const [lastDecision, setLastDecision] = useState<'uphold' | 'overturn' | null>(null);

  const listQuery = useQuery({
    queryKey: ['admin', 'appeals', 'list', status],
    queryFn: ({ signal }) =>
      adminRequest<{ appeals: SafetyAppeal[] }>(
        `/appeals${queryString({ status: status || undefined, limit: 100 })}`,
        { signal },
      ),
  });

  const appeals = listQuery.data?.appeals ?? [];
  const effectiveSelectedId =
    selectedId && appeals.some((item) => item.id === selectedId)
      ? selectedId
      : (appeals[0]?.id ?? null);

  const detailQuery = useQuery({
    queryKey: ['admin', 'appeals', 'detail', effectiveSelectedId],
    queryFn: ({ signal }) =>
      adminRequest<AdminAppealDetail>(`/appeals/${effectiveSelectedId}`, { signal }),
    enabled: Boolean(effectiveSelectedId),
  });

  const decide = useMutation({
    mutationFn: (input: { decision: 'uphold' | 'overturn'; reason: string }) =>
      adminRequest<AdminAppealDecisionResult>(`/appeals/${effectiveSelectedId}/decide`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: (result, variables) => {
      setRestored(result.restored);
      setLastDecision(variables.decision);
      setReason('');
      toast({
        title: variables.decision === 'overturn' ? 'Appeal overturned' : 'Appeal upheld',
        description:
          variables.decision === 'overturn'
            ? 'The restriction was lifted and the decision was audited.'
            : 'The decision was recorded and the member was notified.',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'appeals'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'cases'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
    },
  });

  const submitDecision = (decision: 'uphold' | 'overturn') => {
    if (reason.trim().length < 3) {
      setReasonError('Add a reason of at least 3 characters before deciding.');
      return;
    }
    setReasonError(null);
    decide.mutate({ decision, reason: reason.trim() });
  };

  const detail = detailQuery.data;
  const openAppeal =
    detail && (detail.appeal.status === 'submitted' || detail.appeal.status === 'under_review');

  return (
    <>
      <PageHeader
        eyebrow="Appeals"
        title="Appeals workspace"
        description="Review appeals against the original case and restriction. Uphold to keep the restriction, or overturn to lift it and restore access."
      />

      <div className="grid gap-5 xl:grid-cols-12">
        <div className="xl:col-span-4">
          <Panel className="p-4">
            <Select
              id="appeal-status-filter"
              label="Appeal status"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">All appeals</option>
              {APPEAL_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </Select>
          </Panel>

          <div className="mt-4">
            {listQuery.isPending ? (
              <LoadingState label="Loading appeals…" />
            ) : listQuery.isError ? (
              <QueryError error={listQuery.error} onRetry={() => void listQuery.refetch()} />
            ) : appeals.length === 0 ? (
              <EmptyState
                icon={<Scale className="size-5" aria-hidden="true" />}
                title={status ? 'No appeals with this status' : 'No appeals yet'}
                description={
                  status
                    ? 'Choose another status or view all appeals.'
                    : 'When a restricted member submits an appeal, it appears here for review.'
                }
              />
            ) : (
              <ul className="space-y-2" aria-label="Appeal list">
                {appeals.map((appeal) => {
                  const selected = appeal.id === effectiveSelectedId;
                  return (
                    <li key={appeal.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(appeal.id);
                          setReason('');
                          setReasonError(null);
                          setRestored(null);
                          setLastDecision(null);
                        }}
                        aria-pressed={selected}
                        className={`w-full rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ember-400 focus-visible:outline-none ${
                          selected
                            ? 'border-ember-500/50 bg-ember-500/[0.07]'
                            : 'border-white/10 bg-ink-850 hover:border-white/20 hover:bg-ink-800'
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-cream-50">
                            {appeal.username ? `@${appeal.username}` : shortId(appeal.id)}
                          </span>
                          <Badge tone={statusTone(appeal.status)}>{humanize(appeal.status)}</Badge>
                        </span>
                        <span className="mt-1.5 block line-clamp-2 text-xs leading-relaxed text-cream-400">
                          {appeal.caseSummary ?? appeal.reason}
                        </span>
                        <span className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-cream-500">
                          {appeal.restriction ? (
                            <Badge tone={restrictionTone(appeal.restriction.type)}>
                              {humanize(appeal.restriction.type)}
                            </Badge>
                          ) : (
                            <Badge>Suspension</Badge>
                          )}
                          <span>Submitted {formatDateTime(appeal.createdAt)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="xl:col-span-8">
          {!effectiveSelectedId ? (
            <EmptyState
              icon={<Gavel className="size-5" aria-hidden="true" />}
              title="Select an appeal"
              description="Choose an appeal from the list to see the member's reason, the original case, and the restriction."
            />
          ) : detailQuery.isPending ? (
            <LoadingState label="Loading appeal details…" />
          ) : detailQuery.isError ? (
            <QueryError error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
          ) : detail ? (
            <div className="space-y-5">
              {restored ? (
                <Panel
                  tone="raised"
                  className={`border p-5 ${
                    restored.restrictionLifted
                      ? 'border-tide-500/40 bg-tide-500/[0.08]'
                      : 'border-white/15'
                  }`}
                  role="status"
                >
                  <div className="flex items-start gap-3">
                    {restored.restrictionLifted ? (
                      <CheckCircle2
                        className="mt-0.5 size-5 shrink-0 text-tide-300"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheck
                        className="mt-0.5 size-5 shrink-0 text-cream-300"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <h2 className="text-base font-semibold text-cream-50">
                        {restored.restrictionLifted
                          ? 'Access restored — restriction lifted'
                          : lastDecision === 'uphold'
                            ? 'Appeal upheld — restriction stays in place'
                            : 'Decision recorded'}
                      </h2>
                      <p className="mt-1 text-sm text-cream-300">
                        {restored.restrictionLifted
                          ? `The restriction was lifted at ${formatDateTime(restored.restrictionLiftedAt)}.`
                          : 'No restriction was lifted by this decision.'}{' '}
                        Account status:{' '}
                        <span className="font-medium text-cream-100">
                          {restored.accountStatus ? humanize(restored.accountStatus) : 'Unknown'}
                        </span>
                      </p>
                    </div>
                  </div>
                </Panel>
              ) : null}

              <Panel className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-2xs font-semibold tracking-[0.1em] text-cream-500 uppercase">
                      Appeal {shortId(detail.appeal.id)}
                    </p>
                    <h2 className="mt-1 text-2xl text-cream-50">
                      {detail.subject?.displayName ?? detail.subject?.username ?? 'Member'}
                      {detail.subject ? (
                        <span className="ml-2 text-base font-normal text-cream-400">
                          @{detail.subject.username}
                        </span>
                      ) : null}
                    </h2>
                  </div>
                  <Badge tone={statusTone(detail.appeal.status)}>
                    {humanize(detail.appeal.status)}
                  </Badge>
                </div>

                <dl className="mt-3 grid gap-x-8 sm:grid-cols-2">
                  <DetailRow label="Submitted">{formatDateTime(detail.appeal.createdAt)}</DetailRow>
                  <DetailRow label="Account status">
                    {detail.subject ? (
                      <Badge tone={statusTone(detail.subject.status)}>
                        {humanize(detail.subject.status)}
                      </Badge>
                    ) : (
                      'Unknown'
                    )}
                  </DetailRow>
                  {detail.subject ? (
                    <DetailRow label="Account">
                      <Link
                        to={`/users/${detail.subject.id}`}
                        className="text-ember-300 hover:underline"
                      >
                        View user record →
                      </Link>
                    </DetailRow>
                  ) : null}
                  {detail.appeal.decidedAt ? (
                    <DetailRow label="Decided">
                      {formatDateTime(detail.appeal.decidedAt)}
                      {detail.appeal.decidedByUsername
                        ? ` by @${detail.appeal.decidedByUsername}`
                        : ''}
                    </DetailRow>
                  ) : null}
                </dl>

                <div className="mt-4 rounded-md border border-white/10 bg-ink-900/50 p-4">
                  <h3 className="text-xs font-semibold tracking-[0.08em] text-cream-500 uppercase">
                    Member&apos;s statement
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-cream-100">
                    {detail.appeal.reason}
                  </p>
                </div>

                {detail.appeal.decisionReason ? (
                  <div className="mt-3 rounded-md border border-white/10 bg-ink-900/50 p-4">
                    <h3 className="text-xs font-semibold tracking-[0.08em] text-cream-500 uppercase">
                      Decision reason
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-cream-100">
                      {detail.appeal.decisionReason}
                    </p>
                  </div>
                ) : null}
              </Panel>

              {openAppeal && canWrite ? (
                <Panel className="p-5">
                  <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
                    Decide this appeal
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-cream-400">
                    Both choices require a reason and are written to the audit log. Overturning
                    lifts the active restriction and restores the account status.
                  </p>
                  <div className="mt-4 space-y-3">
                    <Textarea
                      id="appeal-decision-reason"
                      label="Decision reason"
                      required
                      rows={3}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      error={
                        reasonError ?? (decide.isError ? errorMessage(decide.error) : undefined)
                      }
                      hint="Shared with the member in their appeal outcome."
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        loading={decide.isPending && decide.variables?.decision === 'uphold'}
                        disabled={decide.isPending}
                        onClick={() => submitDecision('uphold')}
                        leftIcon={<ShieldCheck className="size-4" aria-hidden="true" />}
                      >
                        Uphold
                      </Button>
                      <Button
                        loading={decide.isPending && decide.variables?.decision === 'overturn'}
                        disabled={decide.isPending}
                        onClick={() => submitDecision('overturn')}
                        leftIcon={<RotateCcw className="size-4" aria-hidden="true" />}
                      >
                        Overturn
                      </Button>
                    </div>
                  </div>
                </Panel>
              ) : openAppeal ? (
                <Panel className="p-4 text-xs text-cream-500">
                  Your role has read-only access to appeal decisions.
                </Panel>
              ) : null}

              <Panel className="p-5">
                <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
                  Original restriction
                </h2>
                {detail.appeal.restriction ? (
                  <div className="mt-3 rounded-md border border-white/10 bg-ink-900/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone={restrictionTone(detail.appeal.restriction.type)}>
                        {humanize(detail.appeal.restriction.type)}
                      </Badge>
                      <span className="text-xs text-cream-400">
                        {detail.appeal.restriction.liftedAt
                          ? `Lifted ${formatDateTime(detail.appeal.restriction.liftedAt)}`
                          : detail.appeal.restriction.expiresAt
                            ? `Expires ${formatDateTime(detail.appeal.restriction.expiresAt)}`
                            : 'No expiry'}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-cream-200">
                      {detail.appeal.restriction.reason}
                    </p>
                    {detail.appeal.restriction.scopes.length > 0 ? (
                      <p className="mt-2 text-xs text-cream-500">
                        Scopes: {detail.appeal.restriction.scopes.map(humanize).join(', ')}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-cream-500">
                    No restriction is linked to this appeal. It may relate to a direct suspension.
                  </p>
                )}
              </Panel>

              <Panel className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
                    Original case
                  </h2>
                  {detail.case ? (
                    <Link
                      to={`/cases/${detail.case.case.id}`}
                      className="text-xs text-ember-300 hover:underline"
                    >
                      Open full case →
                    </Link>
                  ) : null}
                </div>
                {detail.case ? (
                  <div className="mt-3 space-y-4">
                    <div>
                      <p className="text-sm font-medium text-cream-100">
                        {detail.case.case.summary}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <Badge tone={statusTone(detail.case.case.status)}>
                          {humanize(detail.case.case.status)}
                        </Badge>
                        <Badge tone={statusTone(detail.case.case.priority)}>
                          {humanize(detail.case.case.priority)} priority
                        </Badge>
                        <span className="text-xs text-cream-500">
                          Opened {formatDateTime(detail.case.case.openedAt)}
                        </span>
                      </div>
                    </div>
                    <div>
                      <h3 className="text-xs font-semibold tracking-[0.08em] text-cream-500 uppercase">
                        Evidence
                      </h3>
                      <ul className="mt-2 space-y-2">
                        {detail.case.evidence.map((entry) => (
                          <li
                            key={entry.reportId}
                            className="rounded-md border border-white/10 bg-ink-900/50 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Badge tone="warning">{humanize(entry.category)}</Badge>
                              <span className="text-2xs text-cream-500">
                                {entry.reporterUsername ? `@${entry.reporterUsername}` : 'Reporter'}{' '}
                                · {formatDateTime(entry.createdAt)}
                              </span>
                            </div>
                            <p className="mt-2 text-sm leading-relaxed text-cream-200">
                              {entry.description?.trim() || 'No description provided.'}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </div>
                    {detail.case.actions.length > 0 ? (
                      <div>
                        <h3 className="text-xs font-semibold tracking-[0.08em] text-cream-500 uppercase">
                          Actions taken
                        </h3>
                        <ul className="mt-2 space-y-2">
                          {detail.case.actions.map((action) => (
                            <li key={action.id} className="text-sm text-cream-300">
                              <span className="font-medium text-cream-100">
                                {humanize(action.actionType)}
                              </span>{' '}
                              — {action.reason}
                              <span className="block text-2xs text-cream-500">
                                {action.moderatorUsername
                                  ? `@${action.moderatorUsername}`
                                  : 'Staff'}{' '}
                                · {formatDateTime(action.createdAt)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-cream-500">
                    No moderation case is linked to this appeal.
                  </p>
                )}
              </Panel>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
