import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingState } from '@kismet/ui';
import { useAuth } from '../lib/auth';

/** Route guard: waits for the session check, then redirects guests to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-ink-950">
        <LoadingState label="Checking your session…" />
      </div>
    );
  }
  if (!me) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <>{children}</>;
}

/** Sends members who have not finished onboarding to /onboarding. */
export function RequireOnboarded({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const location = useLocation();
  if (me && !me.onboardingComplete && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }
  return <>{children}</>;
}
