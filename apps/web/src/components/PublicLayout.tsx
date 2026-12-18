import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, NavBar } from '@kismet/ui';
import { useAuth } from '../lib/auth';
import { SiteFooter } from './SiteFooter';

/** Layout for public pages (profile, style guide): signed-out header or member shortcuts. */
export function PublicLayout({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col bg-ink-950">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <NavBar
        links={[
          { label: 'Home', href: '/' },
          { label: 'Style guide', href: '/styleguide' },
        ]}
        actions={
          me ? (
            <Link to="/settings">
              <Button variant="secondary" size="sm">
                Settings
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login">
                <Button variant="ghost" size="sm">
                  Log in
                </Button>
              </Link>
              <Link to="/register">
                <Button size="sm">Join Kismet</Button>
              </Link>
            </>
          )
        }
      />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12"
      >
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
