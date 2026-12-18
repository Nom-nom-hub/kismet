import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  FileSearch,
  MessageSquarePlus,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import type {
  AdminRestrictionType,
  ModerationCaseDetail,
  ModerationCaseListItem,
} from '@kismet/shared';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Input,
  LoadingState,
  Panel,
  Select,
  Textarea,
  useToast,
} from '@kismet/ui';
import { adminRequest, errorMessage, queryString } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  formatDateTime,
  humanize,
  nextStatuses,
  restrictionTone,
  shortId,
  statusTone,
} from '../lib/format';
import { Link } from '../lib/router';
import { DetailRow, PageHeader, QueryError } from '../components/layout';
import { ReasonDialog } from '../components/dialogs';

const CASE_STATUSES = ['open', 'triaged', 'investigating', 'escalated', 'actioned', 'closed'];
const PRIORITIES = ['urgent', 'high', 'medium', 'low'];
const CATEGORIES = [
  'harassment',
  'impersonation',
  'spam',
  'hate_speech',
  'threats',
  'sexual_content',
  'self_harm',
  'underage',
  'other',
];
const RESTRICTION_TYPES: Array<{ value: AdminRestrictionType; label: string }> = [
  { value: 'warning', label: 'Warning — no feature limit' },
  { value: 'feature_restriction', label: 'Feature limit' },
  { value: 'suspension', label: 'Suspension' },
  { value: 'ban', label: 'Ban' },
];
const RESTRICTION_SCOPES = ['matchmaking', 'messaging', 'calls', 'rooms', 'discovery', 'events'];

export function CasesPage() {
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [assigned, setAssigned] = useState('');

  const filters = { status, priority, category, assigned, limit: 100 };
  const casesQuery = useQuery({
    queryKey: ['admin', 'cases', filters],
    queryFn: ({ signal }) =>
      adminRequest<{ cases: ModerationCaseListItem[] }>(`/cases${queryString(filters)}`, {
        signal,
      }),
  });

  const hasFilters = Boolean(status || priority || category || assigned);

  return (
    <>
      <PageHeader
        eyebrow="Moderation"
        title="Case queue"
        description="Reports grouped into cases, ordered by priority. Open a case to review evidence, assign it, add notes, apply a restriction, or close it."
      />

      <Panel className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Select
            id="case-filter-status"
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Any status</option>
            {CASE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <Select
            id="case-filter-priority"
            label="Priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
          >
            <option value="">Any priority</option>
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <Select
            id="case-filter-category"
            label="Category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">Any category</option>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>
          <Select
            id="case-filter-assigned"
            label="Assigned"
            value={assigned}
            onChange={(event) => setAssigned(event.target.value)}
          >
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
          </Select>
          <div className="flex items-end">
            <Button
              variant="secondary"
              fullWidth
              disabled={!hasFilters}
              onClick={() => {
                setStatus('');
                setPriority('');
                setCategory('');
                setAssigned('');
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      </Panel>

      <div className="mt-5">
        {casesQuery.isPending ? (
          <LoadingState label="Loading cases…" />
        ) : casesQuery.isError ? (
          <QueryError error={casesQuery.error} onRetry={() => void casesQuery.refetch()} />
        ) : casesQuery.data.cases.length === 0 ? (
          <EmptyState
            icon={<FileSearch className="size-5" aria-hidden="true" />}
            title={hasFilters ? 'No cases match these filters' : 'No cases yet'}
            description={
              hasFilters
                ? 'Try a wider filter or clear the filters to see the full queue.'
                : 'When members submit reports, grouped cases appear here for triage.'
            }
            action={
              hasFilters ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setStatus('');
                    setPriority('');
                    setCategory('');
                    setAssigned('');
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <caption className="sr-only">Moderation case queue</caption>
                <thead className="border-b border-white/10 bg-white/[0.02] text-2xs tracking-[0.08em] text-cream-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Case
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Subject
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Priority
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Categories
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Reports
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Assigned
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {casesQuery.data.cases.map((item) => (
                    <tr key={item.id} className="align-top hover:bg-white/[0.025]">
                      <td className="max-w-md px-4 py-3">
                        <Link
                          to={`/cases/${item.id}`}
                          className="font-medium text-cream-50 underline-offset-4 hover:text-ember-300 hover:underline"
                        >
                          {item.summary}
                        </Link>
                        <p className="mt-1 font-mono text-2xs text-cream-500">{shortId(item.id)}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {item.subjectUserId && item.subjectUsername ? (
                          <Link
                            to={`/users/${item.subjectUserId}`}
                            className="text-cream-200 hover:text-ember-300 hover:underline"
                          >
                            @{item.subjectUsername}
                          </Link>
                        ) : (
                          <span className="text-cream-500">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(item.priority)}>{humanize(item.priority)}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(item.status)}>{humanize(item.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-cream-300">
                        {item.categories.length > 0
                          ? item.categories.map(humanize).join(', ')
                          : '—'}
                      </td>
                      <td className="px-4 py-3 tabular-nums text-cream-200">
                        {item.reportCount}
                        {item.openAppeals > 0 ? (
                          <span className="ml-2 text-2xs text-warning-300">
                            {item.openAppeals} appeal{item.openAppeals === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-cream-300">
                        {item.assignedModeratorUsername ? (
                          `@${item.assignedModeratorUsername}`
                        ) : (
                          <span className="text-cream-500">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(item.updatedAt)}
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

function RestrictionDialog({
  open,
  onOpenChange,
  caseId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  onDone: () => void;
}) {
  if (!open) return null;
  return <RestrictionDialogContent onOpenChange={onOpenChange} caseId={caseId} onDone={onDone} />;
}

function RestrictionDialogContent({
  onOpenChange,
  caseId,
  onDone,
}: {
  onOpenChange: (open: boolean) => void;
  caseId: string;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [type, setType] = useState<AdminRestrictionType>('warning');
  const [scopes, setScopes] = useState<string[]>([]);
  const [reason, setReason] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      adminRequest<{ restrictionId: string | null }>(`/cases/${caseId}/enforce`, {
        method: 'POST',
        body,
      }),
    onSuccess: (result) => {
      toast({
        title: result.restrictionId ? 'Restriction applied' : 'Warning applied',
        description: result.restrictionId
          ? 'The restriction is active and the case status was updated.'
          : 'The warning was recorded on the case.',
        variant: 'success',
      });
      onOpenChange(false);
      onDone();
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (reason.trim().length < 3) {
      setFormError('Add a reason of at least 3 characters.');
      return;
    }
    if (type === 'feature_restriction' && scopes.length === 0) {
      setFormError('Choose at least one feature scope.');
      return;
    }
    let isoExpiry: string | undefined;
    if (expiresAt) {
      const parsed = new Date(expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setFormError('The expiry must be in the future.');
        return;
      }
      isoExpiry = parsed.toISOString();
    }
    mutation.mutate({
      type,
      scopes: type === 'feature_restriction' ? scopes : [],
      reason: reason.trim(),
      ...(isoExpiry ? { expiresAt: isoExpiry } : {}),
    });
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title="Apply restriction"
      description="This writes a moderation action and an audit entry. The member is notified and can appeal non-warning restrictions."
      size="lg"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="restriction-form"
            variant={type === 'ban' || type === 'suspension' ? 'danger' : 'primary'}
            loading={mutation.isPending}
          >
            Apply {humanize(type).toLowerCase()}
          </Button>
        </>
      }
    >
      <form id="restriction-form" onSubmit={handleSubmit} className="space-y-4">
        <Select
          id="restriction-type"
          label="Restriction type"
          value={type}
          onChange={(event) => setType(event.target.value as AdminRestrictionType)}
        >
          {RESTRICTION_TYPES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>

        {type === 'feature_restriction' ? (
          <fieldset>
            <legend className="text-sm font-medium text-cream-200">
              Features to limit <span className="text-ember-400">*</span>
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {RESTRICTION_SCOPES.map((scope) => (
                <label
                  key={scope}
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-white/10 bg-ink-900/60 px-3 py-2 text-sm text-cream-200 hover:border-white/20"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-ember-500"
                    checked={scopes.includes(scope)}
                    onChange={(event) =>
                      setScopes((current) =>
                        event.target.checked
                          ? [...current, scope]
                          : current.filter((value) => value !== scope),
                      )
                    }
                  />
                  {humanize(scope)}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <Textarea
          id="restriction-reason"
          label="Reason"
          required
          rows={3}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          hint="Shown to the member and recorded in the audit log."
        />

        {type !== 'warning' ? (
          <Input
            id="restriction-expiry"
            label="Expires at (optional)"
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.target.value)}
            hint="Leave empty for no automatic expiry. You can lift the restriction later."
          />
        ) : null}

        {formError || mutation.isError ? (
          <p role="alert" className="text-sm text-danger-300">
            {formError ?? errorMessage(mutation.error)}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

function CloseCaseDialog({
  open,
  onOpenChange,
  caseId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  caseId: string;
  onDone: () => void;
}) {
  if (!open) return null;
  return <CloseCaseDialogContent onOpenChange={onOpenChange} caseId={caseId} onDone={onDone} />;
}

function CloseCaseDialogContent({
  onOpenChange,
  caseId,
  onDone,
}: {
  onOpenChange: (open: boolean) => void;
  caseId: string;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [resolution, setResolution] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      adminRequest(`/cases/${caseId}`, {
        method: 'PATCH',
        body: { status: 'closed', resolution: resolution.trim() },
      }),
    onSuccess: () => {
      toast({
        title: 'Case closed',
        description: 'The resolution was recorded.',
        variant: 'success',
      });
      onOpenChange(false);
      onDone();
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (resolution.trim().length < 3) {
      setLocalError('Add a resolution of at least 3 characters.');
      return;
    }
    setLocalError(null);
    mutation.mutate();
  };

  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      title="Close this case"
      description="Closing marks linked reports as resolved and records the resolution in the audit log."
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="close-case-form"
            variant="danger"
            loading={mutation.isPending}
          >
            Close case
          </Button>
        </>
      }
    >
      <form id="close-case-form" onSubmit={handleSubmit} className="space-y-3">
        <Textarea
          id="close-case-resolution"
          label="Resolution"
          required
          rows={4}
          value={resolution}
          onChange={(event) => setResolution(event.target.value)}
          error={localError ?? undefined}
          hint="Summarise what was decided and any action taken."
        />
        {mutation.isError ? (
          <p role="alert" className="text-sm text-danger-300">
            {errorMessage(mutation.error)}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

function LiftRestrictionDialog({
  restrictionId,
  open,
  onOpenChange,
  onDone,
}: {
  restrictionId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const mutation = useMutation({
    mutationFn: (reason: string) =>
      adminRequest(`/restrictions/${restrictionId}/lift`, { method: 'POST', body: { reason } }),
    onSuccess: () => {
      toast({
        title: 'Restriction lifted',
        description: 'The member is no longer limited.',
        variant: 'success',
      });
      onOpenChange(false);
      onDone();
    },
  });
  return (
    <ReasonDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Lift this restriction"
      description="Lifting restores the restricted features. This is recorded as a moderation action and an audit entry."
      label="Reason for lifting"
      confirmLabel="Lift restriction"
      loading={mutation.isPending}
      error={mutation.isError ? errorMessage(mutation.error) : null}
      onSubmit={(reason) => mutation.mutate(reason)}
    />
  );
}

export function CaseDetailPage({ caseId }: { caseId: string }) {
  const { user, can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canWrite = can('moderation:write');

  const [restrictionOpen, setRestrictionOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [liftId, setLiftId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['admin', 'cases', caseId],
    queryFn: ({ signal }) => adminRequest<ModerationCaseDetail>(`/cases/${caseId}`, { signal }),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', 'cases'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'audit'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    void queryClient.invalidateQueries({ queryKey: ['admin', 'metrics'] });
  };

  const assign = useMutation({
    mutationFn: () => adminRequest(`/cases/${caseId}/assign`, { method: 'POST', body: {} }),
    onSuccess: () => {
      toast({
        title: 'Assigned to you',
        description: 'This case is now in your queue.',
        variant: 'success',
      });
      invalidate();
    },
    onError: (error) => {
      toast({
        title: 'Could not assign case',
        description: errorMessage(error),
        variant: 'danger',
      });
    },
  });

  const transition = useMutation({
    mutationFn: (status: string) =>
      adminRequest(`/cases/${caseId}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      toast({ title: 'Case status updated', variant: 'success' });
      setNextStatus('');
      invalidate();
    },
    onError: (error) => {
      toast({
        title: 'Could not update status',
        description: errorMessage(error),
        variant: 'danger',
      });
    },
  });

  const addNote = useMutation({
    mutationFn: (text: string) =>
      adminRequest(`/cases/${caseId}/notes`, { method: 'POST', body: { note: text } }),
    onSuccess: () => {
      toast({ title: 'Note added', variant: 'success' });
      setNote('');
      invalidate();
    },
  });

  if (detailQuery.isPending) return <LoadingState label="Loading case…" className="mt-8" />;
  if (detailQuery.isError) {
    return (
      <>
        <Link to="/cases" className="text-sm text-cream-400 hover:text-cream-100">
          ← Back to cases
        </Link>
        <QueryError error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />
      </>
    );
  }

  const detail = detailQuery.data;
  const item = detail.case;
  const transitions = nextStatuses(item.status);
  const assignedToMe = item.assignedModeratorId === user?.id;

  return (
    <>
      <Link
        to="/cases"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-cream-400 hover:text-cream-100"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to cases
      </Link>

      <PageHeader
        eyebrow={`Case ${shortId(item.id)}`}
        title={item.summary}
        actions={
          <>
            <Badge tone={statusTone(item.priority)}>{humanize(item.priority)} priority</Badge>
            <Badge tone={statusTone(item.status)}>{humanize(item.status)}</Badge>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-8">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Evidence ({detail.evidence.length})
            </h2>
            {detail.evidence.length === 0 ? (
              <EmptyState
                className="mt-4"
                title="No evidence attached"
                description="No reports are linked to this case."
              />
            ) : (
              <ul className="mt-4 space-y-4">
                {detail.evidence.map((entry) => (
                  <li
                    key={entry.reportId}
                    className="rounded-md border border-white/10 bg-ink-900/50 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="warning">{humanize(entry.category)}</Badge>
                        <span className="text-xs text-cream-400">
                          {humanize(entry.contextType)}
                          {entry.contextId ? ` · ${shortId(entry.contextId, 12)}` : ''}
                        </span>
                      </div>
                      <span className="text-xs text-cream-500">
                        {formatDateTime(entry.createdAt)}
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-cream-100">
                      {entry.description?.trim()
                        ? entry.description
                        : 'No written description provided.'}
                    </p>
                    <p className="mt-2 text-xs text-cream-500">
                      Reported by{' '}
                      {entry.reporterUsername ? (
                        <span className="text-cream-300">@{entry.reporterUsername}</span>
                      ) : (
                        'unknown reporter'
                      )}
                    </p>
                    {Object.keys(entry.snapshot ?? {}).length > 0 ? (
                      <details className="mt-3">
                        <summary className="cursor-pointer text-xs font-medium text-cream-400 hover:text-cream-200">
                          Context snapshot
                        </summary>
                        <pre className="mt-2 max-h-56 overflow-auto rounded-md border border-white/10 bg-ink-950 p-3 font-mono text-2xs leading-relaxed text-cream-300">
                          {JSON.stringify(entry.snapshot, null, 2)}
                        </pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Notes ({detail.notes.length})
            </h2>
            {detail.notes.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">No internal notes yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {detail.notes.map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-md border border-white/10 bg-ink-900/50 p-4"
                  >
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-cream-100">
                      {entry.notes}
                    </p>
                    <p className="mt-2 text-xs text-cream-500">
                      {entry.authorUsername ? `@${entry.authorUsername}` : 'Staff'} ·{' '}
                      {formatDateTime(entry.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {canWrite ? (
              <form
                className="mt-5 space-y-3 border-t border-white/10 pt-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (note.trim().length === 0) {
                    setNoteError('Write a note before saving.');
                    return;
                  }
                  setNoteError(null);
                  addNote.mutate(note.trim());
                }}
              >
                <Textarea
                  id="case-note"
                  label="Add an internal note"
                  rows={3}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  error={noteError ?? (addNote.isError ? errorMessage(addNote.error) : undefined)}
                  placeholder="What did you check or decide?"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={addNote.isPending}
                  leftIcon={<MessageSquarePlus className="size-3.5" aria-hidden="true" />}
                >
                  Add note
                </Button>
              </form>
            ) : (
              <p className="mt-4 text-xs text-cream-500">
                Your role has read-only access to notes.
              </p>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Moderation history
            </h2>
            {detail.actions.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">No moderation actions recorded yet.</p>
            ) : (
              <ol className="mt-4 space-y-4">
                {detail.actions.map((action) => (
                  <li key={action.id} className="relative border-l border-white/10 pl-4">
                    <p className="text-sm font-medium text-cream-100">
                      {humanize(action.actionType)}
                      <span className="ml-2 text-xs font-normal text-cream-500">
                        {action.moderatorUsername ? `by @${action.moderatorUsername}` : ''} ·{' '}
                        {formatDateTime(action.createdAt)}
                      </span>
                    </p>
                    <p className="mt-1 text-sm text-cream-300">{action.reason}</p>
                    {action.notes ? (
                      <p className="mt-1 text-xs text-cream-400">{action.notes}</p>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>

        <div className="space-y-5 xl:col-span-4">
          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Workflow
            </h2>
            <dl className="mt-2 grid grid-cols-2 gap-x-4">
              <DetailRow label="Subject">
                {item.subjectUserId && item.subjectUsername ? (
                  <Link
                    to={`/users/${item.subjectUserId}`}
                    className="text-ember-300 hover:underline"
                  >
                    @{item.subjectUsername}
                  </Link>
                ) : (
                  'No subject account'
                )}
              </DetailRow>
              <DetailRow label="Assigned">
                {item.assignedModeratorUsername
                  ? `@${item.assignedModeratorUsername}`
                  : 'Unassigned'}
              </DetailRow>
              <DetailRow label="Opened">{formatDateTime(item.openedAt)}</DetailRow>
              <DetailRow label="Updated">{formatDateTime(item.updatedAt)}</DetailRow>
            </dl>

            {canWrite ? (
              <div className="mt-4 space-y-4 border-t border-white/10 pt-4">
                {assignedToMe ? (
                  <p className="flex items-center gap-2 text-xs text-tide-300">
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    This case is assigned to you.
                  </p>
                ) : (
                  <Button
                    variant="secondary"
                    fullWidth
                    loading={assign.isPending}
                    onClick={() => assign.mutate()}
                    leftIcon={<UserPlus className="size-4" aria-hidden="true" />}
                  >
                    Assign to me
                  </Button>
                )}

                {transitions.length > 0 ? (
                  <div className="space-y-2">
                    <Select
                      id="case-next-status"
                      label="Move status to"
                      value={nextStatus}
                      onChange={(event) => setNextStatus(event.target.value)}
                    >
                      <option value="">Choose a status…</option>
                      {transitions.map((value) => (
                        <option key={value} value={value}>
                          {humanize(value)}
                        </option>
                      ))}
                    </Select>
                    <Button
                      variant="secondary"
                      size="sm"
                      fullWidth
                      disabled={!nextStatus}
                      loading={transition.isPending}
                      onClick={() => transition.mutate(nextStatus)}
                    >
                      Update status
                    </Button>
                  </div>
                ) : null}

                <div className="grid gap-2">
                  <Button
                    onClick={() => setRestrictionOpen(true)}
                    leftIcon={<ShieldAlert className="size-4" aria-hidden="true" />}
                    disabled={!item.subjectUserId}
                  >
                    Apply restriction
                  </Button>
                  {item.status !== 'closed' ? (
                    <Button
                      variant="danger"
                      onClick={() => setCloseOpen(true)}
                      leftIcon={<CheckCircle2 className="size-4" aria-hidden="true" />}
                    >
                      Close case
                    </Button>
                  ) : (
                    <p className="rounded-md border border-white/10 bg-white/[0.02] p-3 text-xs text-cream-400">
                      This case is closed
                      {item.resolution ? `: ${item.resolution}` : '.'}
                    </p>
                  )}
                </div>
                {!item.subjectUserId ? (
                  <p className="text-xs text-cream-500">
                    A restriction can only be applied when the case has a subject account.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 border-t border-white/10 pt-4 text-xs text-cream-500">
                Your role has read-only access to case actions.
              </p>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Restrictions on this account
            </h2>
            {detail.restrictions.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">
                No restrictions recorded for this account.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {detail.restrictions.map((restriction) => {
                  const lifted = Boolean(restriction.liftedAt);
                  return (
                    <li
                      key={restriction.id}
                      className="rounded-md border border-white/10 bg-ink-900/50 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge tone={restrictionTone(restriction.type)}>
                          {humanize(restriction.type)}
                        </Badge>
                        <span className="text-2xs text-cream-500">
                          {lifted
                            ? `Lifted ${formatDateTime(restriction.liftedAt)}`
                            : restriction.expiresAt
                              ? `Expires ${formatDateTime(restriction.expiresAt)}`
                              : 'No expiry'}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-cream-300">
                        {restriction.reason}
                      </p>
                      {restriction.scopes.length > 0 ? (
                        <p className="mt-1 text-2xs text-cream-500">
                          Scopes: {restriction.scopes.map(humanize).join(', ')}
                        </p>
                      ) : null}
                      <p className="mt-1 text-2xs text-cream-500">
                        Started {formatDateTime(restriction.startsAt)}
                        {restriction.expiresAt
                          ? ` · Expires ${formatDateTime(restriction.expiresAt)}`
                          : ''}
                      </p>
                      {canWrite && !lifted ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-2"
                          onClick={() => setLiftId(restriction.id)}
                        >
                          Lift restriction
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel className="p-5">
            <h2 className="font-sans text-base font-semibold tracking-normal text-cream-50">
              Related appeals
            </h2>
            {detail.appeals.length === 0 ? (
              <p className="mt-3 text-sm text-cream-500">No appeals filed by this account.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {detail.appeals.map((appeal) => (
                  <li
                    key={appeal.id}
                    className="rounded-md border border-white/10 bg-ink-900/50 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-2xs text-cream-400">
                        {shortId(appeal.id)}
                      </span>
                      <Badge tone={statusTone(appeal.status)}>{humanize(appeal.status)}</Badge>
                    </div>
                    <p className="mt-1.5 text-xs text-cream-300">{appeal.reason}</p>
                    <Link
                      to="/appeals"
                      className="mt-2 inline-flex text-xs text-ember-300 hover:underline"
                    >
                      Open appeals workspace →
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <RestrictionDialog
        open={restrictionOpen}
        onOpenChange={setRestrictionOpen}
        caseId={caseId}
        onDone={invalidate}
      />
      <CloseCaseDialog
        open={closeOpen}
        onOpenChange={setCloseOpen}
        caseId={caseId}
        onDone={invalidate}
      />
      <LiftRestrictionDialog
        restrictionId={liftId}
        open={liftId !== null}
        onOpenChange={(open) => {
          if (!open) setLiftId(null);
        }}
        onDone={invalidate}
      />
    </>
  );
}
