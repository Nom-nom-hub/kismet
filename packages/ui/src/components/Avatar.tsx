import { cn } from '../lib/cn';
import { PresenceDot, type PresenceStatus } from './Badge';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<AvatarSize, string> = {
  xs: 'size-6 text-[0.6rem]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-20 text-2xl',
};

const FALLBACK_TONES = [
  'bg-ember-500/20 text-ember-300 border-ember-500/30',
  'bg-tide-500/15 text-tide-300 border-tide-500/30',
  'bg-iris-500/20 text-iris-300 border-iris-500/30',
  'bg-warning-500/15 text-warning-300 border-warning-500/30',
  'bg-info-500/15 text-info-300 border-info-500/30',
] as const;

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase() || '?';
}

function toneForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return FALLBACK_TONES[hash % FALLBACK_TONES.length] ?? FALLBACK_TONES[0];
}

export interface AvatarProps {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  presence?: PresenceStatus;
  className?: string;
}

export function Avatar({ name, src, size = 'md', presence, className }: AvatarProps) {
  const initials = initialsFromName(name);
  return (
    <span className={cn('relative inline-flex shrink-0', className)}>
      {src ? (
        <img
          src={src}
          alt={name}
          className={cn('rounded-full border border-white/10 object-cover', SIZES[size])}
        />
      ) : (
        <span
          role="img"
          aria-label={name}
          className={cn(
            'inline-flex items-center justify-center rounded-full border font-semibold tracking-wide select-none',
            SIZES[size],
            toneForName(name),
          )}
        >
          {initials}
        </span>
      )}
      {presence ? (
        <span className="absolute -right-0.5 -bottom-0.5">
          <PresenceDot status={presence} />
        </span>
      ) : null}
    </span>
  );
}
