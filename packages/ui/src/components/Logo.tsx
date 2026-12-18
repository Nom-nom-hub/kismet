import { useId } from 'react';
import { cn } from '../lib/cn';

export interface KismetMarkProps {
  size?: number;
  className?: string;
  /** Accessible name. Pass an empty string when the mark sits next to visible text. */
  title?: string;
}

/**
 * "The Crossing": a K whose two arms meet at a spark. Ivory stem, Ember upper arm,
 * Tide lower arm. Works from 16px (favicon) to billboard scale.
 */
export function KismetMark({ size = 32, className, title = 'Kismet' }: KismetMarkProps) {
  const gradientId = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1d1729" />
          <stop offset="1" stopColor="#0a0910" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${gradientId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="15.25"
        fill="none"
        stroke="#2a243b"
        strokeWidth="1.5"
      />
      <rect x="16" y="14" width="7" height="36" rx="3.5" fill="#f4f1fa" />
      <path
        d="M25.5 32 L45 15.5"
        fill="none"
        stroke="#ff6b4a"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M25.5 32 L45 48.5"
        fill="none"
        stroke="#57e2c6"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <circle cx="25.5" cy="32" r="2.6" fill="#0a0910" />
    </svg>
  );
}

export interface KismetWordmarkProps {
  className?: string;
}

/** Lowercase Fraunces wordmark. Uses live text so it always uses the loaded font. */
export function KismetWordmark({ className }: KismetWordmarkProps) {
  return (
    <span
      className={cn(
        'font-display text-[1.45em] leading-none font-semibold tracking-[-0.035em] text-cream-50',
        className,
      )}
    >
      kismet
    </span>
  );
}

export interface KismetLogoProps {
  size?: number;
  withWordmark?: boolean;
  className?: string;
}

export function KismetLogo({ size = 32, withWordmark = true, className }: KismetLogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 text-[1.25rem]', className)}>
      <KismetMark size={size} title={withWordmark ? '' : 'Kismet'} />
      {withWordmark ? <KismetWordmark /> : null}
    </span>
  );
}
