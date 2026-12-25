import type { ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { LoadingState } from '@kismet/ui';
import { AppShell } from './components/AppShell';
import { CallOverlay } from './components/CallOverlay';
import { RequireAuth, RequireOnboarded } from './components/RequireAuth';
import { readCookie } from './lib/api';
import { CallProvider } from './lib/call';
import { MatchProvider } from './lib/match';
import { SocialRealtimeProvider } from './lib/social';
import { AuthProvider, useAuth } from './lib/auth';
import { useAppViewport } from './lib/viewport';
import { Home } from './pages/Home';
import { RecentlyMet } from './pages/RecentlyMet';
import { Rooms } from './pages/Rooms';
import { RoomDetail } from './pages/RoomDetail';
import { RoomInvite } from './pages/RoomInvite';
import { Events } from './pages/Events';
import { EventDetail } from './pages/EventDetail';
import { Discover } from './pages/Discover';
import { Friends } from './pages/Friends';
import { Messages } from './pages/Messages';
import { Notifications } from './pages/Notifications';
import { Landing } from './pages/Landing';
import { Match } from './pages/Match';
import { NotFound } from './pages/NotFound';
import { Onboarding } from './pages/Onboarding';
import { PublicProfile } from './pages/PublicProfile';
import { StyleGuide } from './pages/StyleGuide';
import { ForgotPassword } from './pages/auth/ForgotPassword';
import { Login } from './pages/auth/Login';
import { Register } from './pages/auth/Register';
import { ResetPassword } from './pages/auth/ResetPassword';
import { VerifyEmail } from './pages/auth/VerifyEmail';
import { AccountSettings } from './pages/settings/AccountSettings';
import { DataSettings } from './pages/settings/DataSettings';
import { PrivacySettings } from './pages/settings/PrivacySettings';
import { NotificationSettings } from './pages/settings/NotificationSettings';
import { ProfileSettings } from './pages/settings/ProfileSettings';
import { SessionsSettings } from './pages/settings/SessionsSettings';
import { SettingsLayout } from './pages/settings/SettingsLayout';
import { SafetyCentre } from './pages/SafetyCentre';
import { Circles } from './pages/Circles';
import { CircleDetail } from './pages/CircleDetail';
import { Interests } from './pages/Interests';
import { Reputation } from './pages/Reputation';
import { Prompts } from './pages/Prompts';
import { Activities } from './pages/Activities';

function FullPageLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink-950">
      <LoadingState label="Loading Kismet…" />
    </div>
  );
}

/** `/` shows the landing page to guests and the member home to signed-in members. */
function HomeRoute() {
  const { me, isLoading } = useAuth();
  // The CSRF cookie is readable and only exists for signed-in sessions, so it is a
  // cheap hint to show a loader instead of flashing the landing page after login.
  if (isLoading && readCookie('kismet_csrf')) return <FullPageLoading />;
  if (!me) return <Landing />;
  return (
    <RequireOnboarded>
      <AppShell>
        <Home />
      </AppShell>
    </RequireOnboarded>
  );
}

/** Auth pages are for guests; signed-in members are sent to their home. */
function GuestOnly({ children }: { children: ReactNode }) {
  const { me, isLoading } = useAuth();
  if (isLoading) return <FullPageLoading />;
  if (me) return <Navigate to={me.onboardingComplete ? '/' : '/onboarding'} replace />;
  return <>{children}</>;
}

export function App() {
  useAppViewport();
  return (
    <AuthProvider>
      <SocialRealtimeProvider>
        <CallProvider>
          <MatchProvider>
            <Routes>
              <Route path="/" element={<HomeRoute />} />
              <Route
                path="/login"
                element={
                  <GuestOnly>
                    <Login />
                  </GuestOnly>
                }
              />
              <Route
                path="/register"
                element={
                  <GuestOnly>
                    <Register />
                  </GuestOnly>
                }
              />
              <Route
                path="/verify-email"
                element={
                  <GuestOnly>
                    <VerifyEmail />
                  </GuestOnly>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <GuestOnly>
                    <ForgotPassword />
                  </GuestOnly>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <GuestOnly>
                    <ResetPassword />
                  </GuestOnly>
                }
              />
              <Route
                path="/onboarding"
                element={
                  <RequireAuth>
                    <AppShell>
                      <Onboarding />
                    </AppShell>
                  </RequireAuth>
                }
              />
              <Route path="/u/:username" element={<PublicProfile />} />
              <Route
                path="/settings"
                element={
                  <RequireAuth>
                    <RequireOnboarded>
                      <AppShell>
                        <SettingsLayout />
                      </AppShell>
                    </RequireOnboarded>
                  </RequireAuth>
                }
              >
                <Route index element={<Navigate to="account" replace />} />
                <Route path="account" element={<AccountSettings />} />
                <Route path="profile" element={<ProfileSettings />} />
                <Route path="privacy" element={<PrivacySettings />} />
                <Route path="notifications" element={<NotificationSettings />} />
                <Route path="sessions" element={<SessionsSettings />} />
                <Route path="data" element={<DataSettings />} />
                <Route path="safety" element={<SafetyCentre />} />
              </Route>
              <Route
                path="/match"
                element={
                  <RequireAuth>
                    <RequireOnboarded>
                      <AppShell>
                        <Match />
                      </AppShell>
                    </RequireOnboarded>
                  </RequireAuth>
                }
              />
              {[
                { path: '/discover', element: <Discover /> },
                { path: '/recently-met', element: <RecentlyMet /> },
                { path: '/rooms', element: <Rooms /> },
                { path: '/rooms/join/:token', element: <RoomInvite /> },
                { path: '/rooms/:id', element: <RoomDetail /> },
                { path: '/events', element: <Events /> },
                { path: '/events/:id', element: <EventDetail /> },
                { path: '/friends', element: <Friends /> },
                { path: '/messages', element: <Messages /> },
                { path: '/notifications', element: <Notifications /> },
                { path: '/safety', element: <SafetyCentre /> },
                { path: '/circles', element: <Circles /> },
                { path: '/circles/:id', element: <CircleDetail /> },
                { path: '/interests', element: <Interests /> },
                { path: '/reputation', element: <Reputation /> },
                { path: '/prompts', element: <Prompts /> },
                { path: '/activities', element: <Activities /> },
              ].map((item) => (
                <Route
                  key={item.path}
                  path={item.path}
                  element={
                    <RequireAuth>
                      <RequireOnboarded>
                        <AppShell>{item.element}</AppShell>
                      </RequireOnboarded>
                    </RequireAuth>
                  }
                />
              ))}
              <Route path="/styleguide" element={<StyleGuide />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            <CallOverlay />
          </MatchProvider>
        </CallProvider>
      </SocialRealtimeProvider>
    </AuthProvider>
  );
}

export { Outlet };
