import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { Avatar, Badge, Button, NavBar } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { assetUrl } from '../lib/api';
import { SiteFooter } from './SiteFooter';

/** Shell for signed-in members: top navigation, profile shortcut and logout. */
export function AppShell({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname;

  const links = [
    { label: 'Home', href: '/', active: path === '/' },
    { label: 'Match', href: '/match', active: path === '/match' },
    {
      label: 'My profile',
      href: me ? `/u/${me.user.username}` : '/',
      active: path.startsWith('/u/'),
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
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
      <SiteFooter />
    </div>
  );
}
