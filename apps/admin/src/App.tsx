import { useEffect, type ReactNode } from 'react';
import { ErrorState, LoadingState, Panel, ToastProvider } from '@kismet/ui';
import type { AdminPermission } from '@kismet/shared';
import { AppShell, RoleDenied } from './components/layout';
import { AuthProvider, useAuth } from './lib/auth';
import { Link, matchRoute, navigate, usePathname } from './lib/router';
import { AppealsPage } from './pages/AppealsPage';
import { AuditPage } from './pages/AuditPage';
import { CaseDetailPage, CasesPage } from './pages/CasesPage';
import { LoginPage } from './pages/LoginPage';
import { EventsPage, EventDetailPage, RoomsPage, RoomDetailPage } from './pages/OversightPage';
import { OverviewPage } from './pages/OverviewPage';
import { UserDetailPage, UsersPage } from './pages/UsersPage';

function FullPageLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-950">
      <LoadingState label="Checking your staff session…" />
    </div>
  );
}

function Protected({ permission, children }: { permission: AdminPermission; children: ReactNode }) {
  const { user, can } = useAuth();
  if (!can(permission)) {
    return <RoleDenied role={user?.role ?? 'unknown'} permission={permission} />;
  }
  return <>{children}</>;
}

function NotFound() {
  return (
    <Panel className="mx-auto mt-10 max-w-lg p-8 text-center">
      <h1 className="text-2xl text-cream-50">Screen not found</h1>
      <p className="mt-2 text-sm text-cream-400">
        That admin screen does not exist. Use the navigation to pick a workspace.
      </p>
      <Link
        to="/"
        className="mt-5 inline-flex h-9 items-center rounded-full border border-white/10 bg-ink-700 px-4 text-sm text-cream-100 hover:bg-ink-600"
      >
        Back to overview
      </Link>
    </Panel>
  );
}

function RouteView() {
  const pathname = usePathname();
  const { can, user } = useAuth();

  if (pathname === '/' || pathname === '/login') return <OverviewPage />;
  if (pathname === '/cases') {
    return (
      <Protected permission="moderation:read">
        <CasesPage />
      </Protected>
    );
  }
  const caseMatch = matchRoute(pathname, '/cases/:id');
  if (caseMatch?.id) {
    return (
      <Protected permission="moderation:read">
        <CaseDetailPage caseId={caseMatch.id} />
      </Protected>
    );
  }
  if (pathname === '/appeals') {
    return (
      <Protected permission="appeals:read">
        <AppealsPage />
      </Protected>
    );
  }
  if (pathname === '/users') {
    return (
      <Protected permission="users:read">
        <UsersPage />
      </Protected>
    );
  }
  const userMatch = matchRoute(pathname, '/users/:id');
  if (userMatch?.id) {
    return (
      <Protected permission="users:read">
        <UserDetailPage userId={userMatch.id} />
      </Protected>
    );
  }
  if (pathname === '/rooms') {
    return (
      <Protected permission="oversight:read">
        <RoomsPage />
      </Protected>
    );
  }
  const roomMatch = matchRoute(pathname, '/rooms/:id');
  if (roomMatch?.id) {
    return (
      <Protected permission="oversight:read">
        <RoomDetailPage roomId={roomMatch.id} />
      </Protected>
    );
  }
  if (pathname === '/events') {
    return (
      <Protected permission="oversight:read">
        <EventsPage />
      </Protected>
    );
  }
  const eventMatch = matchRoute(pathname, '/events/:id');
  if (eventMatch?.id) {
    return (
      <Protected permission="oversight:read">
        <EventDetailPage eventId={eventMatch.id} />
      </Protected>
    );
  }
  if (pathname === '/audit') {
    return (
      <Protected permission="audit:read">
        <AuditPage />
      </Protected>
    );
  }
  if (pathname === '/metrics') {
    if (!can('metrics:read')) {
      return <RoleDenied role={user?.role ?? 'unknown'} permission="metrics:read" />;
    }
    return <OverviewPage />;
  }
  return <NotFound />;
}

function RoutedApp() {
  const { user, isLoading, loadError, refetch } = useAuth();
  const pathname = usePathname();

  useEffect(() => {
    if (user && pathname === '/login') navigate('/', { replace: true });
  }, [user, pathname]);

  if (isLoading) return <FullPageLoading />;
  if (loadError) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink-950 px-4">
        <ErrorState
          title="Cannot check your admin session"
          description={loadError instanceof Error ? loadError.message : 'The API did not respond.'}
          onRetry={refetch}
          className="w-full max-w-lg"
        />
      </div>
    );
  }
  if (!user) return <LoginPage />;

  return (
    <AppShell>
      <RouteView />
    </AppShell>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <RoutedApp />
      </AuthProvider>
    </ToastProvider>
  );
}
