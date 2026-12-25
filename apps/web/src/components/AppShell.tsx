import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CalendarClock,
  Clock,
  Compass,
  Home as HomeIcon,
  Menu as MenuIcon,
  MessageCircle,
  MessageSquare,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  UserPlus,
  UserRound,
  Users,
  UsersRound,
  Video,
} from 'lucide-react';
import type { ConversationListResponse, SafetyOverviewResponse } from '@kismet/shared';
import { KismetLogo } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { apiRequest } from '../lib/api';
import { useSocialEvents } from '../lib/social';
import { MemberMenu, type MenuGroup } from './MemberMenu';

/**
 * Minimal member shell: a small logo header, a two-item bottom bar on phones and a menu
 * (bottom sheet on phones, side drawer on larger screens) that holds every secondary page.
 * Nothing competes with the single primary action on the current screen.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const path = location.pathname;
  const [menuOpen, setMenuOpen] = useState(false);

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

  // Keep a focused message field clear of the bottom bar when the on-screen keyboard opens.
  useEffect(() => {
    const handleFocus = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.matches('input, textarea, select, [contenteditable="true"]')) {
        window.setTimeout(() => target.scrollIntoView({ block: 'center' }), 300);
      }
    };
    document.addEventListener('focusin', handleFocus);
    return () => document.removeEventListener('focusin', handleFocus);
  }, []);

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const unreadMessages = (conversationsQuery.data?.conversations ?? []).reduce(
    (sum, item) => sum + item.unreadCount,
    0,
  );
  const unreadNotifications = notificationsQuery.data?.count ?? 0;
  const unreadTotal = unreadMessages + unreadNotifications;
  const badgeText = (count: number) => (count > 99 ? '99+' : count > 0 ? String(count) : undefined);

  const handleLogout = async () => {
    await logout();
    setMenuOpen(false);
    navigate('/login', { replace: true });
  };

  const groups = useMemo<MenuGroup[]>(
    () => [
      {
        title: 'Meet',
        links: [
          { label: 'Home', href: '/', icon: <HomeIcon className="size-4" />, active: path === '/' },
          {
            label: 'Discover',
            href: '/discover',
            icon: <Compass className="size-4" />,
            active: path === '/discover',
          },
          {
            label: 'Rooms',
            href: '/rooms',
            icon: <Users className="size-4" />,
            active: path.startsWith('/rooms'),
          },
          {
            label: 'Events',
            href: '/events',
            icon: <CalendarClock className="size-4" />,
            active: path.startsWith('/events'),
          },
          {
            label: 'Circles',
            href: '/circles',
            icon: <UsersRound className="size-4" />,
            active: path.startsWith('/circles'),
          },
          {
            label: 'Interests',
            href: '/interests',
            icon: <Tag className="size-4" />,
            active: path === '/interests',
          },
          {
            label: 'Activities',
            href: '/activities',
            icon: <Sparkles className="size-4" />,
            active: path === '/activities',
          },
          {
            label: 'Prompts',
            href: '/prompts',
            icon: <MessageCircle className="size-4" />,
            active: path === '/prompts',
          },
        ],
      },
      {
        title: 'People',
        links: [
          {
            label: 'Friends',
            href: '/friends',
            icon: <UserPlus className="size-4" />,
            active: path === '/friends',
          },
          {
            label: 'Messages',
            href: '/messages',
            icon: <MessageSquare className="size-4" />,
            active: path === '/messages',
            badge: badgeText(unreadMessages),
          },
          {
            label: 'Notifications',
            href: '/notifications',
            icon: <Bell className="size-4" />,
            active: path === '/notifications',
            badge: badgeText(unreadNotifications),
          },
          {
            label: 'Recently met',
            href: '/recently-met',
            icon: <Clock className="size-4" />,
            active: path === '/recently-met',
          },
          {
            label: 'My profile',
            href: me ? `/u/${me.user.username}` : '/',
            icon: <UserRound className="size-4" />,
            active: path.startsWith('/u/'),
          },
          {
            label: 'Reputation',
            href: '/reputation',
            icon: <ShieldCheck className="size-4" />,
            active: path === '/reputation',
          },
        ],
      },
      {
        title: 'Account',
        links: [
          {
            label: 'Safety',
            href: '/settings/safety',
            icon: <ShieldCheck className="size-4" />,
            active: path === '/safety' || path === '/settings/safety',
          },
          {
            label: 'Settings',
            href: '/settings',
            icon: <Settings className="size-4" />,
            active: path.startsWith('/settings') && path !== '/settings/safety',
          },
          {
            label: 'Style guide',
            href: '/styleguide',
            icon: <Video className="size-4" />,
            active: path === '/styleguide',
          },
        ],
      },
    ],
    [path, me, unreadMessages, unreadNotifications],
  );

  const onOnboarding = path === '/onboarding';

  return (
    <div className="flex min-h-app flex-col bg-ink-950">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-white/5 bg-ink-950/85 pt-[max(0.25rem,env(safe-area-inset-top,0px))] backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-safe sm:px-6">
          <Link to="/" className="shrink-0 rounded-md" aria-label="Kismet home">
            <KismetLogo size={27} />
          </Link>
          {!onOnboarding ? (
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="hidden min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 text-sm font-medium text-cream-100 transition-colors hover:border-white/20 hover:bg-white/10 md:inline-flex"
            >
              <MenuIcon className="size-4" aria-hidden="true" />
              Menu
              {unreadTotal > 0 ? (
                <span className="size-2 rounded-full bg-ember-400" aria-hidden="true" />
              ) : null}
            </button>
          ) : null}
        </div>
      </header>

      {activeRestrictions.length > 0 ? (
        <div
          className="border-b border-warning-500/30 bg-warning-500/10"
          role="status"
          data-testid="restriction-banner"
        >
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-safe py-2.5 text-sm text-warning-200 sm:px-6">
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
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-safe pt-5 pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))] outline-none sm:px-6 sm:pt-7 md:pb-12"
      >
        {children}
      </main>

      {!onOnboarding ? (
        <nav
          aria-label="Mobile"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-ink-950/90 pb-safe backdrop-blur-xl md:hidden"
          style={{ bottom: 'var(--keyboard-inset, 0px)' }}
        >
          <div className="mx-auto grid h-14 max-w-md grid-cols-2 items-center gap-1 px-3">
            <Link
              to="/"
              aria-current={path === '/' ? 'page' : undefined}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-sm font-medium transition-colors ${
                path === '/'
                  ? 'bg-white/8 text-cream-50'
                  : 'text-cream-400 hover:bg-white/5 hover:text-cream-100'
              }`}
            >
              <HomeIcon className="size-5" aria-hidden="true" />
              Home
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={unreadTotal > 0 ? `Menu, ${unreadTotal} unread` : 'Menu'}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full text-sm font-medium text-cream-400 transition-colors hover:bg-white/5 hover:text-cream-100"
            >
              <MenuIcon className="size-5" aria-hidden="true" />
              Menu
              {unreadTotal > 0 ? (
                <span
                  className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ember-500 px-1 text-[10px] font-semibold text-ink-950"
                  aria-hidden="true"
                >
                  {badgeText(unreadTotal)}
                </span>
              ) : null}
            </button>
          </div>
        </nav>
      ) : null}

      <MemberMenu
        open={menuOpen}
        onClose={closeMenu}
        groups={groups}
        me={me}
        onLogout={handleLogout}
      />
    </div>
  );
}
