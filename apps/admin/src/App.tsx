import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSearch, Gauge, KeyRound, ScrollText, ShieldCheck, Users } from 'lucide-react';
import { API_PREFIX, type SuccessEnvelope } from '@kismet/shared';
import { apiUrl, loadClientConfig } from '@kismet/config/client';
import { Badge, EmptyState, KismetLogo, Panel, Spinner } from '@kismet/ui';

const config = loadClientConfig(import.meta.env);

interface ApiHealth {
  status: string;
  version: string;
  environment: string;
  service: string;
}

async function fetchHealth(signal?: AbortSignal): Promise<ApiHealth> {
  const response = await fetch(apiUrl(config, `${API_PREFIX}/health`), {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as SuccessEnvelope<ApiHealth>;
  if (!body.data) throw new Error('Unexpected health response');
  return body.data;
}

const PLANNED_MODULES: Array<{ title: string; body: string; icon: ReactNode }> = [
  {
    title: 'Reports & cases',
    body: 'Triage queue, case notes, evidence and escalation.',
    icon: <FileSearch className="size-4" aria-hidden="true" />,
  },
  {
    title: 'Accounts & restrictions',
    body: 'Search users, review history, apply audited restrictions.',
    icon: <Users className="size-4" aria-hidden="true" />,
  },
  {
    title: 'Moderator access',
    body: 'Role-based access with least privilege and session controls.',
    icon: <KeyRound className="size-4" aria-hidden="true" />,
  },
  {
    title: 'Audit log',
    body: 'Every privileged action recorded and searchable.',
    icon: <ScrollText className="size-4" aria-hidden="true" />,
  },
  {
    title: 'System health',
    body: 'API, database, Redis, matchmaking and WebRTC signals.',
    icon: <Gauge className="size-4" aria-hidden="true" />,
  },
  {
    title: 'Safety appeals',
    body: 'Appeals workflow and moderator review.',
    icon: <ShieldCheck className="size-4" aria-hidden="true" />,
  },
];

export function App() {
  const health = useQuery({
    queryKey: ['admin-api-health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: 1,
    refetchInterval: 30_000,
  });

  return (
    <div className="min-h-dvh bg-ink-950">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-950/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <KismetLogo size={28} />
            <span className="h-5 w-px bg-white/15" aria-hidden="true" />
            <span className="text-sm font-medium tracking-wide text-cream-300 uppercase">
              Admin console
            </span>
          </div>
          <Badge tone="warning">Phase 1 scaffold</Badge>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Internal only
        </p>
        <h1 className="mt-2 max-w-2xl text-4xl text-cream-50 sm:text-5xl">
          Moderation and operations, kept apart from the member app.
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-cream-300">
          The admin console is a separate application with its own bundle and origin path. It has no
          sign-in yet by design: admin authentication, role-based access control and every
          moderation tool arrive in Phase 8, after the safety data model and workflows exist.
        </p>

        <Panel className="mt-8 flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h2 className="font-sans text-sm font-semibold tracking-normal text-cream-100">
              Kismet API
            </h2>
            <p className="mt-1 text-xs text-cream-400">
              Live check against{' '}
              <code className="font-mono">{apiUrl(config, `${API_PREFIX}/health`)}</code>
            </p>
          </div>
          {health.isPending ? (
            <span className="inline-flex items-center gap-2 text-sm text-cream-400">
              <Spinner size="sm" /> Checking…
            </span>
          ) : health.isError ? (
            <Badge tone="warning">API unreachable</Badge>
          ) : (
            <Badge tone="tide">
              API {health.data.status} · v{health.data.version} · {health.data.environment}
            </Badge>
          )}
        </Panel>

        <section className="mt-10" aria-labelledby="planned-modules">
          <h2
            id="planned-modules"
            className="font-sans text-xs font-semibold tracking-[0.1em] text-cream-400 uppercase"
          >
            Planned modules (Phase 8)
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PLANNED_MODULES.map((module) => (
              <Panel key={module.title} className="p-5">
                <span className="inline-flex size-9 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-cream-300">
                  {module.icon}
                </span>
                <h3 className="mt-4 font-sans text-sm font-semibold tracking-normal text-cream-100">
                  {module.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-cream-400">{module.body}</p>
                <p className="mt-3 text-2xs tracking-[0.08em] text-cream-500 uppercase">Planned</p>
              </Panel>
            ))}
          </div>
        </section>

        <EmptyState
          className="mt-10"
          title="Nothing to moderate here yet"
          description="The safety features that feed this console are built in Phase 7. Until then, this app stays a signed-out shell on purpose."
        />
      </main>

      <footer className="border-t border-white/10 py-6">
        <p className="mx-auto w-full max-w-5xl px-4 text-xs text-cream-500 sm:px-6">
          Kismet Admin · separate app · never linked from the member navigation
        </p>
      </footer>
    </div>
  );
}
