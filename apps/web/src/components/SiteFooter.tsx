import { Link } from 'react-router-dom';
import { BRAND } from '@kismet/shared';
import { KismetLogo } from '@kismet/ui';
import { ApiStatusPill } from './ApiStatusPill';

export function SiteFooter() {
  return (
    <footer className="border-t border-white/10 bg-ink-950">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-start md:justify-between">
        <div className="max-w-sm">
          <KismetLogo size={28} />
          <p className="mt-3 text-sm leading-relaxed text-cream-400">{BRAND.tagline}</p>
          <p className="mt-4 text-xs text-cream-500">
            Phase 2 build: accounts, profiles and privacy settings are live. Video and rooms arrive
            in later phases. See <code className="font-mono text-cream-400">PROJECT_STATUS.md</code>{' '}
            for the exact state.
          </p>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ApiStatusPill />
          </div>
          <nav
            aria-label="Footer"
            className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-cream-400"
          >
            <Link to="/" className="transition-colors hover:text-cream-100">
              Home
            </Link>
            <Link to="/styleguide" className="transition-colors hover:text-cream-100">
              Style guide
            </Link>
          </nav>
          <p className="text-xs text-cream-500">© 2026 Kismet. Built for real conversation.</p>
        </div>
      </div>
    </footer>
  );
}
