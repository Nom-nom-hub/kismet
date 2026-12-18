import {
  useCallback,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
} from 'react';

export const ADMIN_BASE = '/admin';

function currentPathname(): string {
  if (typeof window === 'undefined') return '/';
  return window.location.pathname;
}

/** Removes the `/admin` mount prefix so routes are written as `/cases`, `/cases/:id`, etc. */
export function stripAdminBase(pathname: string): string {
  let path = pathname;
  if (path === ADMIN_BASE || path === `${ADMIN_BASE}/`) return '/';
  if (path.startsWith(`${ADMIN_BASE}/`)) path = path.slice(ADMIN_BASE.length);
  if (!path.startsWith('/')) path = `/${path}`;
  return path || '/';
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('popstate', callback);
  window.addEventListener('admin:navigate', callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener('admin:navigate', callback);
  };
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  const url = `${ADMIN_BASE}${to.startsWith('/') ? to : `/${to}`}`;
  if (options.replace) window.history.replaceState(null, '', url);
  else window.history.pushState(null, '', url);
  window.dispatchEvent(new Event('admin:navigate'));
}

export function usePathname(): string {
  const pathname = useSyncExternalStore(subscribe, currentPathname, () => '/');
  return stripAdminBase(pathname);
}

export function useNavigate(): (to: string, options?: { replace?: boolean }) => void {
  return useCallback((to: string, options?: { replace?: boolean }) => navigate(to, options), []);
}

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
}

export function Link({ to, onClick, children, ...rest }: LinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      rest.target === '_blank'
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  return (
    <a href={`${ADMIN_BASE}${to}`} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}

export interface MatchedRoute {
  path: string;
  params: Record<string, string>;
}

/** Matches a small set of literal and `:param` routes without an external router dependency. */
export function matchRoute(pathname: string, pattern: string): Record<string, string> | null {
  const pathParts = pathname.split('/').filter(Boolean);
  const patternParts = pattern.split('/').filter(Boolean);
  if (pathParts.length !== patternParts.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < patternParts.length; index += 1) {
    const expected = patternParts[index] ?? '';
    const actual = pathParts[index] ?? '';
    if (expected.startsWith(':')) {
      try {
        params[expected.slice(1)] = decodeURIComponent(actual);
      } catch {
        params[expected.slice(1)] = actual;
      }
    } else if (expected !== actual) {
      return null;
    }
  }
  return params;
}
