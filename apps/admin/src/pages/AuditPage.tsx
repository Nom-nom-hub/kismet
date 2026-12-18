import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText, Search } from 'lucide-react';
import type { AuditLogItem } from '@kismet/shared';
import { Badge, Button, EmptyState, Input, LoadingState, Panel } from '@kismet/ui';
import { adminRequest, queryString } from '../lib/api';
import { formatDateTime, humanize, shortId, summarizeMetadata } from '../lib/format';
import { PageHeader, QueryError } from '../components/layout';

interface AuditFilters {
  actor?: string;
  target?: string;
  action?: string;
  from?: string;
  to?: string;
}

function toIsoStart(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function toIsoEnd(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function AuditPage() {
  const [actor, setActor] = useState('');
  const [target, setTarget] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [applied, setApplied] = useState<AuditFilters>({});

  const query = { ...applied, limit: 100 };
  const logsQuery = useQuery({
    queryKey: ['admin', 'audit', 'list', query],
    queryFn: ({ signal }) =>
      adminRequest<{ logs: AuditLogItem[] }>(`/audit-logs${queryString(query)}`, { signal }),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplied({
      actor: actor.trim() || undefined,
      target: target.trim() || undefined,
      action: action.trim() || undefined,
      from: toIsoStart(from),
      to: toIsoEnd(to),
    });
  };

  const hasFilters = Boolean(
    applied.actor || applied.target || applied.action || applied.from || applied.to,
  );

  const clear = () => {
    setActor('');
    setTarget('');
    setAction('');
    setFrom('');
    setTo('');
    setApplied({});
  };

  return (
    <>
      <PageHeader
        eyebrow="Read-only"
        title="Audit log"
        description="Every privileged action and security-relevant event, newest first. Search by actor, target, action, or date range. Entries cannot be edited or deleted here."
      />

      <Panel className="p-4">
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <Input
            id="audit-actor"
            label="Actor"
            placeholder="Username, email, or ID"
            value={actor}
            onChange={(event) => setActor(event.target.value)}
          />
          <Input
            id="audit-target"
            label="Target"
            placeholder="User, case, or entity ID"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          />
          <Input
            id="audit-action"
            label="Action"
            placeholder="e.g. moderation. or admin."
            value={action}
            onChange={(event) => setAction(event.target.value)}
          />
          <Input
            id="audit-from"
            label="From date"
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
          />
          <Input
            id="audit-to"
            label="To date"
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
          <div className="flex items-end gap-2">
            <Button
              type="submit"
              fullWidth
              leftIcon={<Search className="size-4" aria-hidden="true" />}
            >
              Search
            </Button>
            {hasFilters || actor || target || action || from || to ? (
              <Button variant="secondary" onClick={clear}>
                Clear
              </Button>
            ) : null}
          </div>
        </form>
      </Panel>

      <div className="mt-5">
        {logsQuery.isPending ? (
          <LoadingState label="Loading audit entries…" />
        ) : logsQuery.isError ? (
          <QueryError error={logsQuery.error} onRetry={() => void logsQuery.refetch()} />
        ) : logsQuery.data.logs.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="size-5" aria-hidden="true" />}
            title={hasFilters ? 'No audit entries match these filters' : 'No audit entries yet'}
            description={
              hasFilters
                ? 'Try a wider date range or clear the search fields.'
                : 'Actions such as sign-ins, case changes, and restrictions will be recorded here.'
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Panel className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <caption className="sr-only">Audit log entries</caption>
                <thead className="border-b border-white/10 bg-white/[0.02] text-2xs tracking-[0.08em] text-cream-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Time
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Actor
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Action
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Entity
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Target / metadata
                    </th>
                    <th scope="col" className="px-4 py-3 font-semibold">
                      Raw
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {logsQuery.data.logs.map((entry) => (
                    <tr key={entry.id} className="align-top hover:bg-white/[0.025]">
                      <td className="px-4 py-3 text-xs whitespace-nowrap text-cream-400">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {entry.actorUsername ? (
                          <span className="text-cream-100">@{entry.actorUsername}</span>
                        ) : (
                          <span className="text-cream-500">System</span>
                        )}
                        {entry.actorRole ? (
                          <span className="block text-cream-500">{humanize(entry.actorRole)}</span>
                        ) : null}
                        {entry.actorId ? (
                          <span className="block font-mono text-2xs text-cream-600">
                            {shortId(entry.actorId)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs text-cream-100">{entry.action}</span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {entry.entityType ? (
                          <Badge tone="neutral">{humanize(entry.entityType)}</Badge>
                        ) : (
                          <span className="text-cream-500">—</span>
                        )}
                        {entry.entityId ? (
                          <span className="mt-1 block font-mono text-2xs text-cream-500">
                            {shortId(entry.entityId, 12)}
                          </span>
                        ) : null}
                      </td>
                      <td className="max-w-md px-4 py-3 font-mono text-2xs leading-relaxed break-words text-cream-400">
                        {summarizeMetadata(entry.metadata ?? {})}
                      </td>
                      <td className="px-4 py-3">
                        <details>
                          <summary className="cursor-pointer text-xs text-cream-400 hover:text-cream-200">
                            JSON
                          </summary>
                          <pre className="mt-2 max-h-56 w-72 overflow-auto rounded-md border border-white/10 bg-ink-950 p-2 font-mono text-2xs leading-relaxed whitespace-pre-wrap text-cream-300">
                            {JSON.stringify(entry.metadata, null, 2)}
                          </pre>
                        </details>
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
