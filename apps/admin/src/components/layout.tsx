import type { ReactNode } from 'react';
import {
  CalendarDays,
  DoorOpen,
  FileSearch,
  LayoutDashboard,
  LogOut,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Badge, Button, ErrorState, KismetLogo, Panel } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { Link, useNavigate, usePathname } from '../lib/router';
import { humanize } from '../lib/format';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  matches: (path: string) => boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, matches: (path) => path === '/' },
  {
    to: '/cases',
    label: 'Cases',
    icon: FileSearch,
    matches: (path) => path === '/cases' || path.startsWith('/cases/'),
  },
  {
    to: '/appeals',
    label: 'Appeals',
    icon: ShieldCheck,
    matches: (path) => path === '/appeals' || path.startsWith('/appeals/'),
  },
  {
    to: '/users',
    label: 'Users',
    icon: Users,
    matches: (path) => path === '/users' || path.startsWith('/users/'),
  },
  {
    to: '/rooms',
    label: 'Rooms',
    icon: DoorOpen,
    matches: (path) => path === '/rooms' || path.startsWith('/rooms/'),
  },
  {
    to: '/events',
    label: 'Events',
    icon: CalendarDays,
    matches: (path) => path === '/events' || path.startsWith('/events/'),
  },
  {
    to: '/audit',
    label: 'Audit log',
    icon: ScrollText,
    matches: (path) => path === '/audit',
  },
];

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const active = item.matches(pathname);
        const Icon = item.icon;
        return (
          <li key={item.to}>
            <Link
              to={item.to}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors ${
                active
                  ? 'bg-ember-500/12 font-medium text-cream-50 ring-1 ring-ember-500/25'
                  : 'text-cream-400 hover:bg-white/5 hover:text-cream-100'
              }`}
            >
              <Icon
                className={`size-4 ${active ? 'text-ember-400' : 'text-cream-500'}`}
                aria-hidden="true"
              />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-dvh bg-ink-950 text-cream-100">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-ember-500 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink-950"
      >
        Skip to main content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/10 bg-ink-900 lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-5">
          <KismetLogo size={28} />
          <Badge tone="ember">Admin</Badge>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-5">
          <p className="px-3 pb-2 text-2xs font-semibold tracking-[0.12em] text-cream-500 uppercase">
            Trust &amp; safety
          </p>
          <nav aria-label="Admin sections">
            <NavLinks pathname={pathname} />
          </nav>
          <div className="mt-6 rounded-md border border-white/10 bg-white/[0.02] p-3">
            <p className="text-xs leading-relaxed text-cream-500">
              Every privileged action in this console is written to the audit log.
            </p>
          </div>
        </div>
        <div className="border-t border-white/10 px-4 py-4">
          <p className="truncate text-sm font-medium text-cream-100">{user?.username}</p>
          <p className="truncate text-xs text-cream-500">{user?.email}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <Badge tone={user?.role === 'moderator' ? 'iris' : 'ember'}>
              {humanize(user?.role)}
            </Badge>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleLogout()}
              leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
            >
              Sign out
            </Button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-white/10 bg-ink-950/90 backdrop-blur-xl lg:hidden">
          <div className="flex h-16 items-center justify-between gap-4 px-4">
            <Link to="/" className="inline-flex items-center gap-2">
              <KismetLogo size={26} />
              <Badge tone="ember">Admin</Badge>
            </Link>
            <div className="flex items-center gap-2">
              <Badge tone="iris">{humanize(user?.role)}</Badge>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleLogout()}
                leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
              >
                Sign out
              </Button>
            </div>
          </div>
          <nav aria-label="Admin sections" className="overflow-x-auto px-3 pb-3">
            <ul className="flex min-w-max gap-1">
              {NAV_ITEMS.map((item) => {
                const active = item.matches(pathname);
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-xs whitespace-nowrap ${
                        active
                          ? 'bg-ember-500/15 text-cream-50 ring-1 ring-ember-500/30'
                          : 'text-cream-400 hover:bg-white/5 hover:text-cream-100'
                      }`}
                    >
                      <Icon className="size-3.5" aria-hidden="true" />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </header>

        <main
          id="admin-main"
          className="mx-auto w-full max-w-[1680px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? (
          <p className="text-2xs font-semibold tracking-[0.12em] text-ember-400 uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="mt-1 text-3xl text-cream-50">{title}</h1>
        {description ? (
          <p className="mt-2 text-sm leading-relaxed text-cream-400">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function RoleDenied({
  role,
  permission,
  title = 'You do not have access to this screen',
}: {
  role: string;
  permission: string;
  title?: string;
}) {
  return (
    <Panel className="mx-auto mt-10 max-w-xl p-8 text-center" role="alert">
      <div className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-full border border-warning-500/30 bg-warning-500/10 text-warning-300">
        <ShieldAlert className="size-5" aria-hidden="true" />
      </div>
      <h1 className="text-2xl text-cream-50">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-cream-400">
        The <span className="font-medium text-cream-200">{humanize(role)}</span> role does not
        include <code className="font-mono text-xs text-cream-200">{permission}</code>. The API also
        enforces this permission on the server.
      </p>
      <div className="mt-5">
        <Link
          to="/"
          className="inline-flex h-9 items-center rounded-full border border-white/10 bg-ink-700 px-4 text-sm text-cream-100 hover:border-white/20 hover:bg-ink-600"
        >
          Back to overview
        </Link>
      </div>
    </Panel>
  );
}

export function QueryError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message =
    error instanceof Error ? error.message : 'We could not load this data. Try again.';
  return (
    <ErrorState
      title="Could not load this view"
      description={message}
      onRetry={onRetry}
      className="mt-6"
    />
  );
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2">
      <dt className="text-2xs font-semibold tracking-[0.08em] text-cream-500 uppercase">{label}</dt>
      <dd className="text-sm break-words text-cream-100">{children}</dd>
    </div>
  );
}
