import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/cn';

const CONTROL_BASE =
  'w-full rounded-md border bg-ink-900/80 text-cream-50 placeholder:text-cream-600 transition-[border-color,box-shadow,background-color] duration-150 ease-standard hover:border-white/20 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60';

const CONTROL_STATE = {
  normal: 'border-white/10 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25',
  invalid: 'border-danger-500/70 focus:border-danger-500 focus:ring-2 focus:ring-danger-500/25',
};

function describedBy(id: string, hint?: string, error?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

/** Label + control + hint/error wrapper. Input, Textarea and Select use it internally. */
export function Field({ id, label, hint, error, required, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-cream-200">
        {label}
        {required ? (
          <span className="ml-0.5 text-ember-400" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-cream-500">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailingSlot?: ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    id,
    label,
    hint,
    error,
    leadingIcon,
    trailingSlot,
    className,
    containerClassName,
    required,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const control = (
    <div className="relative">
      {leadingIcon ? (
        <span
          className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-cream-500"
          aria-hidden="true"
        >
          {leadingIcon}
        </span>
      ) : null}
      <input
        ref={ref}
        id={inputId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(inputId, hint, error)}
        className={cn(
          CONTROL_BASE,
          error ? CONTROL_STATE.invalid : CONTROL_STATE.normal,
          'h-11 px-3.5 text-sm',
          Boolean(leadingIcon) && 'pl-10',
          Boolean(trailingSlot) && 'pr-11',
          className,
        )}
        {...rest}
      />
      {trailingSlot ? (
        <span className="absolute top-1/2 right-2 -translate-y-1/2">{trailingSlot}</span>
      ) : null}
    </div>
  );

  if (!label) return control;
  return (
    <Field
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {control}
    </Field>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { id, label, hint, error, className, containerClassName, required, rows = 4, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const control = (
    <textarea
      ref={ref}
      id={inputId}
      rows={rows}
      required={required}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(inputId, hint, error)}
      className={cn(
        CONTROL_BASE,
        error ? CONTROL_STATE.invalid : CONTROL_STATE.normal,
        'resize-y px-3.5 py-3 text-sm',
        className,
      )}
      {...rest}
    />
  );
  if (!label) return control;
  return (
    <Field
      id={inputId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {control}
    </Field>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { id, label, hint, error, className, containerClassName, required, children, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const control = (
    <div className="relative">
      <select
        ref={ref}
        id={selectId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(selectId, hint, error)}
        className={cn(
          CONTROL_BASE,
          error ? CONTROL_STATE.invalid : CONTROL_STATE.normal,
          'h-11 appearance-none px-3.5 pr-10 text-sm',
          className,
        )}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-cream-500"
        aria-hidden="true"
      />
    </div>
  );
  if (!label) return control;
  return (
    <Field
      id={selectId}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={containerClassName}
    >
      {control}
    </Field>
  );
});
