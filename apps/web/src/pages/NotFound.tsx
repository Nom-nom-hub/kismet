import { Link } from 'react-router-dom';
import { NavBar, EmptyState, Button } from '@kismet/ui';
import { SiteFooter } from '../components/SiteFooter';

export function NotFound() {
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
      />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4 py-20 outline-none sm:px-6"
      >
        <EmptyState
          className="w-full"
          title="This page is not here"
          description="The link may be old, or the page has not been built yet. Head back to the start."
          action={
            <Link to="/">
              <Button>Back to home</Button>
            </Link>
          }
        />
      </main>
      <SiteFooter />
    </div>
  );
}
