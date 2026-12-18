import type { ReactNode } from 'react';
import { AlertTriangle, Inbox, LoaderCircle, RefreshCw } from 'lucide-react';
import { cn } from '../lib/cn';
import { Button } from './Button';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

const SPINNER_SIZES = { sm: 'size-4', md: 'size-5', lg: 'size-8' } as const;

export function Spinner({ size = 'md', label = 'Loading', className }: SpinnerProps) {
  return (
    <span role="status" aria-label={label} className={cn('inline-flex text-ember-400', className)}>
      <LoaderCircle className={cn('animate-spin', SPINNER_SIZES[size])} aria-hidden="true" />
    </span>
  );
}

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-shimmer rounded-sm bg-[linear-gradient(90deg,rgb(255_255_255_/_0.04)_0%,rgb(255_255_255_/_0.09)_50%,rgb(255_255_255_/_0.04)_100%)] bg-[length:200%_100%]',
        className,
      )}
    />
  );
}

export interface LoadingStateProps {
  label?: string;
  className?: string;
}

export function LoadingState({ label = 'Loading…', className }: LoadingStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-12 text-center',
        className,
      )}
    >
      <Spinner size="lg" label={label} />
      <p className="text-sm text-cream-400">{label}</p>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center',
        className,
      )}
    >
      <div className="mb-4 inline-flex size-12 items-center justify-center rounded-full border border-white/10 bg-ink-800 text-cream-400">
        {icon ?? <Inbox className="size-5" aria-hidden="true" />}
      </div>
      <h3 className="font-sans text-base font-semibold tracking-normal text-cream-100">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-sm text-cream-400">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  description = 'We could not load this right now. Check your connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border border-danger-500/25 bg-danger-500/[0.06] px-6 py-12 text-center',
        className,
      )}
    >
      <div className="mb-4 inline-flex size-12 items-center justify-center rounded-full border border-danger-500/30 bg-danger-500/10 text-danger-400">
        <AlertTriangle className="size-5" aria-hidden="true" />
      </div>
      <h3 className="font-sans text-base font-semibold tracking-normal text-cream-50">{title}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-cream-300">{description}</p>
      {onRetry ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-5"
          onClick={onRetry}
          leftIcon={<RefreshCw className="size-3.5" aria-hidden="true" />}
        >
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
