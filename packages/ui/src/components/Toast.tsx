import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '../lib/cn';
import {
  ToastContext,
  type ToastContextValue,
  type ToastOptions,
  type ToastRecord,
  type ToastVariant,
} from './toast-context';

const VARIANT_STYLES: Record<ToastVariant, string> = {
  info: 'border-info-500/30 text-info-300',
  success: 'border-tide-500/30 text-tide-300',
  warning: 'border-warning-500/30 text-warning-300',
  danger: 'border-danger-500/30 text-danger-300',
};

const VARIANT_ICONS: Record<ToastVariant, ReactNode> = {
  info: <Info className="size-4" aria-hidden="true" />,
  success: <CircleCheck className="size-4" aria-hidden="true" />,
  warning: <TriangleAlert className="size-4" aria-hidden="true" />,
  danger: <CircleAlert className="size-4" aria-hidden="true" />,
};

let toastCounter = 0;

export interface ToastProviderProps {
  children: ReactNode;
  /** Maximum visible toasts; the oldest is dropped first. */
  max?: number;
}

export function ToastProvider({ children, max = 4 }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (options: ToastOptions) => {
      toastCounter += 1;
      const record: ToastRecord = {
        id: `toast-${toastCounter}`,
        title: options.title,
        description: options.description,
        variant: options.variant ?? 'info',
        durationMs: options.durationMs ?? 5000,
      };
      setToasts((current) => {
        const next = [...current, record];
        while (next.length > max) {
          const dropped = next.shift();
          if (dropped) {
            const timer = timers.current.get(dropped.id);
            if (timer) clearTimeout(timer);
            timers.current.delete(dropped.id);
          }
        }
        return next;
      });
      if (record.durationMs > 0) {
        const timer = setTimeout(() => dismiss(record.id), record.durationMs);
        timers.current.set(record.id, timer);
      }
      return record.id;
    },
    [dismiss, max],
  );

  const value = useMemo<ToastContextValue>(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className="pointer-events-auto flex w-full items-start gap-3 rounded-md border border-white/10 bg-ink-800 p-4 shadow-pop animate-slide-in-right"
          >
            <span className={cn('mt-0.5 shrink-0', VARIANT_STYLES[item.variant].split(' ')[1])}>
              {VARIANT_ICONS[item.variant]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-cream-50">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 text-xs leading-relaxed text-cream-400">{item.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label={`Dismiss notification: ${item.title}`}
              className="-mt-1 -mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-cream-500 transition-colors hover:bg-white/5 hover:text-cream-100"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
