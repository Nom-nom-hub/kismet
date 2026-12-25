import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import type { MeResponse } from '@kismet/shared';
import { Button, KismetLogo } from '@kismet/ui';

export interface MenuLinkItem {
  label: string;
  href: string;
  icon?: ReactNode;
  badge?: ReactNode;
  active?: boolean;
}

export interface MenuGroup {
  title: string;
  links: MenuLinkItem[];
}

export interface MemberMenuProps {
  open: boolean;
  onClose: () => void;
  groups: MenuGroup[];
  me: MeResponse | null;
  onLogout: () => void | Promise<void>;
}

/**
 * Small member menu tucked behind one button: a bottom sheet on phones and a side drawer on
 * larger screens. It owns focus while open, closes on Escape or backdrop tap and returns focus
 * to the trigger. Every secondary destination lives here so the main screen stays calm.
 */
export function MemberMenu({ open, onClose, groups, me, onLogout }: MemberMenuProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === panelRef.current)
      ) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-x-0 top-0 z-50 flex h-app w-full items-end justify-center sm:items-stretch sm:justify-end">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="absolute inset-0 bg-ink-950/75 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[88%] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/10 bg-ink-900 shadow-pop outline-none animate-fade-up sm:h-full sm:max-h-full sm:w-[24rem] sm:rounded-none sm:border-t-0 sm:border-l"
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3">
          <div className="flex items-center gap-2.5">
            <KismetLogo size={26} />
            <h2
              id={titleId}
              className="font-sans text-base font-semibold tracking-normal text-cream-50"
            >
              Menu
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="inline-flex size-11 items-center justify-center rounded-full text-cream-300 transition-colors hover:bg-white/5 hover:text-cream-50"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto overscroll-contain px-3 py-2">
          {groups.map((group) => (
            <div key={group.title} className="py-2">
              <p className="px-3 pb-1.5 text-[11px] font-medium tracking-[0.12em] text-cream-500 uppercase">
                {group.title}
              </p>
              <ul className="space-y-0.5">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      to={link.href}
                      onClick={onClose}
                      aria-current={link.active ? 'page' : undefined}
                      className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors ${
                        link.active
                          ? 'bg-white/8 font-medium text-cream-50'
                          : 'text-cream-300 hover:bg-white/5 hover:text-cream-50'
                      }`}
                    >
                      {link.icon ? (
                        <span
                          className="inline-flex size-5 shrink-0 items-center justify-center text-cream-400"
                          aria-hidden="true"
                        >
                          {link.icon}
                        </span>
                      ) : null}
                      <span className="min-w-0 flex-1 truncate">{link.label}</span>
                      {link.badge ? (
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ember-500/20 px-1.5 text-[11px] font-semibold text-ember-300">
                          {link.badge}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))]">
          <div className="mb-2.5 flex items-center justify-between gap-3 text-xs text-cream-400">
            {me ? <span className="truncate">@{me.user.username}</span> : null}
            {me && !me.user.emailVerified ? (
              <span className="shrink-0 text-warning-300">Email not verified</span>
            ) : null}
          </div>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => void onLogout()}
            leftIcon={<LogOut className="size-4" aria-hidden="true" />}
          >
            Log out
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
