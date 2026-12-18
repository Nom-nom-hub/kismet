import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, ShieldAlert } from 'lucide-react';
import type { ConversationListResponse, SafetyOverviewResponse } from '@kismet/shared';
import { Avatar, Badge, Button, NavBar } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { apiRequest, assetUrl } from '../lib/api';
import { useSocialEvents } from '../lib/social';
import { SiteFooter } from './SiteFooter';

/** Shell for signed-in members: top navigation, badges, profile shortcut and logout. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const path = location.pathname;

  const notificationsQuery = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: () => apiRequest<{ count: number }>('/api/v1/notifications/unread-count'),
    enabled: Boolean(me),
    refetchInterval: 60_000,
  });
  const conversationsQuery = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiRequest<ConversationListResponse>('/api/v1/conversations?limit=100'),
    enabled: Boolean(me),
    refetchInterval: 60_000,
  });
  const safetyQuery = useQuery({
    queryKey: ['safety-overview'],
    queryFn: () => apiRequest<SafetyOverviewResponse>('/api/v1/me/safety'),
    enabled: Boolean(me),
    refetchInterval: 60_000,
  });
  const activeRestrictions = safetyQuery.data?.restrictions ?? [];

  useSocialEvents((event) => {
    if (
      event === 'notification:new' ||
      event === 'message:new' ||
      event === 'message:read' ||
      event === 'message:deleted'
    ) {
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      if (event === 'notification:new') {
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['room-invites'] });
        void queryClient.invalidateQueries({ queryKey: ['rooms'] });
        void queryClient.invalidateQueries({ queryKey: ['events'] });
      }
    }
  });

  const unreadMessages = (conversationsQuery.data?.conversations ?? []).reduce(
    (sum, item) => sum + item.unreadCount,
    0,
  );
  const unreadNotifications = notificationsQuery.data?.count ?? 0;

  const links = [
    { label: 'Home', href: '/', active: path === '/' },
    { label: 'Match', href: '/match', active: path === '/match' },
    { label: 'Discover', href: '/discover', active: path === '/discover' },
    { label: 'Rooms', href: '/rooms', active: path.startsWith('/rooms') },
    { label: 'Events', href: '/events', active: path.startsWith('/events') },
    { label: 'Circles', href: '/circles', active: path.startsWith('/circles') },
    { label: 'Activities', href: '/activities', active: path === '/activities' },
    { label: 'Interests', href: '/interests', active: path === '/interests' },
    { label: 'Prompts', href: '/prompts', active: path === '/prompts' },
    { label: 'Reputation', href: '/reputation', active: path === '/reputation' },
    { label: 'Friends', href: '/friends', active: path === '/friends' },
    {
      label: 'Messages',
      href: '/messages',
      active: path === '/messages',
      badge: unreadMessages > 0 ? (unreadMessages > 99 ? '99+' : unreadMessages) : undefined,
    },
    {
      label: 'Notifications',
      href: '/notifications',
      active: path === '/notifications',
      badge:
        unreadNotifications > 0
          ? unreadNotifications > 99
            ? '99+'
            : unreadNotifications
          : undefined,
    },
    {
      label: 'My profile',
      href: me ? `/u/${me.user.username}` : '/',
      active: path.startsWith('/u/'),
    },
    {
      label: 'Safety',
      href: '/settings/safety',
      active: path === '/safety' || path === '/settings/safety',
    },
    { label: 'Settings', href: '/settings', active: path.startsWith('/settings') },
    { label: 'Style guide', href: '/styleguide', active: path === '/styleguide' },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-ink-950">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <NavBar
        links={links}
        actions={
          <>
            {me && !me.user.emailVerified ? (
              <Badge tone="warning" className="hidden sm:inline-flex">
                Email not verified
              </Badge>
            ) : null}
            {me ? (
              <Link
                to={`/u/${me.user.username}`}
                className="inline-flex items-center gap-2 rounded-full p-0.5 transition-colors hover:bg-white/5"
                aria-label="Open my profile"
              >
                <Avatar
                  name={me.profile.displayName}
                  src={assetUrl(me.profile.avatarUrl)}
                  size="sm"
                />
              </Link>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleLogout()}
              leftIcon={<LogOut className="size-3.5" aria-hidden="true" />}
            >
              Log out
            </Button>
          </>
        }
      />
      {activeRestrictions.length > 0 ? (
        <div
          className="border-b border-warning-500/30 bg-warning-500/10"
          role="status"
          data-testid="restriction-banner"
        >
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-4 py-2.5 text-sm text-warning-200 sm:px-6">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              Your account has {activeRestrictions.length}{' '}
              {activeRestrictions.length === 1 ? 'active restriction' : 'active restrictions'}. Some
              features may be limited.
            </span>
            <Link
              to="/settings/safety"
              className="font-medium underline underline-offset-2 hover:text-warning-100"
            >
              View details and appeal
            </Link>
          </div>
        </div>
      ) : null}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10"
      >
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
