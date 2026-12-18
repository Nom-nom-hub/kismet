import { useQuery } from '@tanstack/react-query';
import { clientConfig, fetchApiHealth } from '../lib/api';

/**
 * Live connectivity indicator backed by GET /api/v1/health.
 * It never invents a status: if the API is down or unreachable it says so.
 */
export function ApiStatusPill() {
  const query = useQuery({
    queryKey: ['api-health'],
    queryFn: ({ signal }) => fetchApiHealth(clientConfig, signal),
    retry: 1,
    refetchInterval: 30_000,
  });

  if (query.isPending) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-cream-400">
        <span className="size-2 rounded-full bg-cream-600" aria-hidden="true" />
        Checking API…
      </span>
    );
  }

  if (query.isError) {
    return (
      <span
        className="inline-flex items-center gap-2 rounded-full border border-warning-500/30 bg-warning-500/10 px-3 py-1 text-xs text-warning-300"
        title={query.error instanceof Error ? query.error.message : 'API unreachable'}
      >
        <span className="size-2 rounded-full bg-warning-500" aria-hidden="true" />
        API unreachable — start it with <code className="font-mono">npm run dev:api</code>
      </span>
    );
  }

  const health = query.data;
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-tide-500/30 bg-tide-500/10 px-3 py-1 text-xs text-tide-300"
      data-testid="api-status"
    >
      <span className="size-2 rounded-full bg-tide-500 animate-pulse-ring" aria-hidden="true" />
      API {health.status} · v{health.version} · {health.environment}
    </span>
  );
}
