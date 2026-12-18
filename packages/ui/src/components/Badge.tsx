import { type ReactNode } from 'react';
import { cn } from '../lib/cn';

export type BadgeTone = 'neutral' | 'ember' | 'tide' | 'iris' | 'danger' | 'warning';

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

const TONES: Record<BadgeTone, string> = {
  neutral: 'border-white/10 bg-white/5 text-cream-300',
  ember: 'border-ember-500/30 bg-ember-500/10 text-ember-300',
  tide: 'border-tide-500/30 bg-tide-500/10 text-tide-300',
  iris: 'border-iris-500/30 bg-iris-500/10 text-iris-300',
  danger: 'border-danger-500/30 bg-danger-500/10 text-danger-300',
  warning: 'border-warning-500/30 bg-warning-500/10 text-warning-300',
};

export function Badge({ tone = 'neutral', children, icon, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-2xs font-medium tracking-[0.02em] whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {icon ? (
        <span className="inline-flex" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}

export type PresenceStatus = 'online' | 'away' | 'busy' | 'offline';

const PRESENCE_COLORS: Record<PresenceStatus, string> = {
  online: 'bg-tide-500',
  away: 'bg-warning-500',
  busy: 'bg-danger-500',
  offline: 'bg-cream-600',
};

const PRESENCE_LABELS: Record<PresenceStatus, string> = {
  online: 'Online',
  away: 'Away',
  busy: 'Do not disturb',
  offline: 'Offline',
};

export interface PresenceDotProps {
  status: PresenceStatus;
  /** Renders the status text next to the dot. */
  withLabel?: boolean;
  className?: string;
}

export function PresenceDot({ status, withLabel = false, className }: PresenceDotProps) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs text-cream-400', className)}>
      <span
        className={cn('size-2.5 rounded-full ring-2 ring-ink-850', PRESENCE_COLORS[status])}
        role="img"
        aria-label={withLabel ? undefined : `Presence: ${PRESENCE_LABELS[status]}`}
      />
      {withLabel ? <span>{PRESENCE_LABELS[status]}</span> : null}
    </span>
  );
}
