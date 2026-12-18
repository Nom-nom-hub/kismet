import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { KismetLogo } from './Logo';

export interface NavLinkItem {
  label: string;
  href: string;
  active?: boolean;
}

export interface NavBarProps {
  links: NavLinkItem[];
  actions?: ReactNode;
  brand?: ReactNode;
  sticky?: boolean;
  className?: string;
  /** Accessible label for the navigation landmark. */
  label?: string;
}

export function NavBar({
  links,
  actions,
  brand,
  sticky = true,
  className,
  label = 'Primary',
}: NavBarProps) {
  return (
    <header
      className={cn(
        'z-30 border-b border-white/8 bg-ink-950/80 backdrop-blur-xl',
        sticky && 'sticky top-0',
        className,
      )}
    >
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-4 px-4 sm:px-6">
        <a href="/" className="shrink-0 rounded-md" aria-label="Kismet home">
          {brand ?? <KismetLogo size={30} />}
        </a>
        <nav
          aria-label={label}
          className="scrollbar-none -mx-1 min-w-0 flex-1 overflow-x-auto px-1"
        >
          <ul className="flex items-center gap-0.5">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  aria-current={link.active ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-9 items-center rounded-full px-3 text-sm whitespace-nowrap transition-colors',
                    link.active
                      ? 'bg-white/8 text-cream-50'
                      : 'text-cream-400 hover:bg-white/5 hover:text-cream-100',
                  )}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
