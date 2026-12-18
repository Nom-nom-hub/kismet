import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  tone?: 'default' | 'raised' | 'outline';
}

/** Base surface for grouped content. Used sparingly so pages never become a wall of cards. */
export function Panel({ tone = 'default', className, ...rest }: PanelProps) {
  const tones = {
    default: 'border-white/10 bg-ink-850 shadow-lift',
    raised: 'border-white/10 bg-ink-800 shadow-pop',
    outline: 'border-white/10 bg-transparent',
  } as const;
  return <div className={cn('rounded-lg border', tones[tone], className)} {...rest} />;
}
