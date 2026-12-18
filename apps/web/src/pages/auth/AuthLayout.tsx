import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CircleCheck, Info } from 'lucide-react';
import { KismetLogo, Panel } from '@kismet/ui';

const ALERT_STYLES = {
  error: 'border-danger-500/30 bg-danger-500/10 text-danger-300',
  success: 'border-tide-500/30 bg-tide-500/10 text-tide-300',
  info: 'border-iris-500/30 bg-iris-500/10 text-iris-300',
} as const;

const ALERT_ICONS = {
  error: <AlertTriangle className="size-4" aria-hidden="true" />,
  success: <CircleCheck className="size-4" aria-hidden="true" />,
  info: <Info className="size-4" aria-hidden="true" />,
} as const;

export interface FormAlertProps {
  tone: 'error' | 'success' | 'info';
  children: ReactNode;
}

/** Inline status message used by the auth and onboarding forms. */
export function FormAlert({ tone, children }: FormAlertProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm leading-relaxed ${ALERT_STYLES[tone]}`}
    >
      <span className="mt-0.5 shrink-0">{ALERT_ICONS[tone]}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered card layout shared by register, login, verify and password pages. */
export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-ink-950">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <div className="bg-aurora relative flex-1">
        <div
          className="bg-grid-faint pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_80%)]"
          aria-hidden="true"
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="relative mx-auto flex w-full max-w-md flex-col px-4 py-8 outline-none sm:px-6 sm:py-14"
        >
          <Link to="/" className="mb-8 inline-flex w-fit rounded-md" aria-label="Kismet home">
            <KismetLogo size={30} />
          </Link>
          <Panel tone="raised" className="p-6 sm:p-8">
            <h1 className="text-3xl text-cream-50">{title}</h1>
            {subtitle ? (
              <p className="mt-2 text-sm leading-relaxed text-cream-400">{subtitle}</p>
            ) : null}
            <div className="mt-6">{children}</div>
          </Panel>
          {footer ? <div className="mt-6 text-center text-sm text-cream-400">{footer}</div> : null}
        </main>
      </div>
    </div>
  );
}
