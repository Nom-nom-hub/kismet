import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export interface MenuProps {
  /** Accessible name for the trigger button. */
  label: string;
  items: MenuItem[];
  trigger?: ReactNode;
  align?: 'start' | 'end';
  className?: string;
}

/**
 * Accessible dropdown menu: aria-haspopup / aria-expanded, role="menu", roving focus
 * with Arrow keys, Escape to close and return focus, outside click to close.
 */
export function Menu({ label, items, trigger, align = 'end', className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    itemRefs.current.find((item) => item && !item.disabled)?.focus();
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const focusEnabled = (startIndex: number, direction: 1 | -1) => {
    const count = items.length;
    for (let step = 0; step < count; step += 1) {
      const index = (startIndex + step * direction + count * count) % count;
      const element = itemRefs.current[index];
      if (element && !element.disabled) {
        element.focus();
        return;
      }
    }
  };

  return (
    <div ref={containerRef} className={cn('relative inline-flex', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="inline-flex size-9 items-center justify-center rounded-full text-cream-300 transition-colors hover:bg-white/5 hover:text-cream-50"
      >
        {trigger ?? (
          <span aria-hidden="true" className="text-lg leading-none">
            ⋯
          </span>
        )}
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={label}
          className={cn(
            'absolute top-full z-40 mt-1.5 min-w-48 rounded-md border border-white/10 bg-ink-800 p-1.5 shadow-pop animate-pop-in',
            align === 'end' ? 'right-0' : 'left-0',
          )}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              close();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              const current = itemRefs.current.findIndex((item) => item === document.activeElement);
              focusEnabled(current + 1, 1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              const current = itemRefs.current.findIndex((item) => item === document.activeElement);
              focusEnabled(current - 1, -1);
            } else if (event.key === 'Tab') {
              close(false);
            }
          }}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onSelect?.();
              }}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm transition-colors outline-none disabled:pointer-events-none disabled:opacity-40',
                item.danger
                  ? 'text-danger-400 hover:bg-danger-500/10 focus-visible:bg-danger-500/10'
                  : 'text-cream-200 hover:bg-white/5 hover:text-cream-50 focus-visible:bg-white/5',
              )}
            >
              {item.icon ? (
                <span className="inline-flex text-current" aria-hidden="true">
                  {item.icon}
                </span>
              ) : null}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
