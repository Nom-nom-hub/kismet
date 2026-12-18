import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { SendHorizontal } from 'lucide-react';
import { cn } from '../lib/cn';
import { Avatar } from './Avatar';
import { Button } from './Button';

export interface ChatMessageData {
  id: string;
  author: string;
  body: string;
  /** ISO timestamp or a preformatted time label. */
  timestamp: string;
  isOwn?: boolean;
  kind?: 'text' | 'system';
  pending?: boolean;
}

export interface ChatMessageProps {
  message: ChatMessageData;
}

export function ChatMessage({ message }: ChatMessageProps) {
  if (message.kind === 'system') {
    return (
      <li className="my-2 text-center text-xs text-cream-500">
        <span>{message.body}</span>
      </li>
    );
  }
  return (
    <li className={cn('flex items-end gap-2.5', message.isOwn && 'flex-row-reverse')}>
      {!message.isOwn ? <Avatar name={message.author} size="sm" /> : null}
      <div className={cn('max-w-[78%]', message.isOwn && 'text-right')}>
        <div
          className={cn(
            'inline-block rounded-lg border px-3.5 py-2 text-left text-sm leading-relaxed break-words whitespace-pre-wrap',
            message.isOwn
              ? 'border-ember-500/25 bg-ember-500/12 text-cream-50'
              : 'border-white/8 bg-ink-800 text-cream-100',
            message.pending && 'opacity-60',
          )}
        >
          {message.body}
        </div>
        <div className="mt-1 flex items-center gap-1.5 px-1 text-2xs text-cream-500">
          {!message.isOwn ? (
            <span className="font-medium text-cream-400">{message.author}</span>
          ) : null}
          <time dateTime={message.timestamp} className="font-mono">
            {formatTime(message.timestamp)}
          </time>
          {message.pending ? <span>Sending…</span> : null}
        </div>
      </div>
    </li>
  );
}

/** Shows HH:MM for ISO timestamps; leaves already-formatted labels untouched. */
export function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export interface ChatComposerProps {
  onSend: (body: string) => void;
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
  className?: string;
}

export function ChatComposer({
  onSend,
  disabled = false,
  maxLength = 2000,
  placeholder = 'Write a message…',
  className,
}: ChatComposerProps) {
  const [value, setValue] = useState('');
  const inputId = useId();
  const trimmed = value.trim();
  const remaining = maxLength - value.length;
  const canSend = !disabled && trimmed.length > 0 && remaining >= 0;

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    onSend(trimmed);
    setValue('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={submit} className={cn('flex items-end gap-2', className)}>
      <label htmlFor={inputId} className="sr-only">
        Message
      </label>
      <textarea
        id={inputId}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        rows={1}
        maxLength={maxLength + 100}
        placeholder={placeholder}
        className="max-h-32 min-h-11 flex-1 resize-none rounded-md border border-white/10 bg-ink-900/80 px-3.5 py-2.5 text-sm text-cream-50 placeholder:text-cream-600 transition-colors hover:border-white/20 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      />
      <Button
        type="submit"
        size="md"
        disabled={!canSend}
        aria-label="Send message"
        className="size-11 shrink-0 px-0"
      >
        <SendHorizontal className="size-4" aria-hidden="true" />
      </Button>
      {remaining <= 100 ? (
        <span
          className={cn(
            'absolute right-3 -bottom-5 text-2xs',
            remaining < 0 ? 'text-danger-400' : 'text-cream-500',
          )}
          aria-live="polite"
        >
          {remaining} characters left
        </span>
      ) : null}
    </form>
  );
}

export interface ChatPanelProps {
  title?: string;
  messages: ChatMessageData[];
  typingLabel?: string | null;
  emptyLabel?: string;
  onSend?: (body: string) => void;
  disabled?: boolean;
  className?: string;
}

export function ChatPanel({
  title = 'Chat',
  messages,
  typingLabel,
  emptyLabel = 'No messages yet. Say hello.',
  onSend,
  disabled = false,
  className,
}: ChatPanelProps) {
  const logRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const element = logRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages.length]);

  return (
    <section
      aria-label={title}
      className={cn('flex min-h-0 flex-col rounded-lg border border-white/8 bg-ink-850', className)}
    >
      <header className="flex items-center justify-between gap-2 border-b border-white/8 px-4 py-3">
        <h3 className="font-sans text-sm font-semibold tracking-normal text-cream-100">{title}</h3>
        <span className="inline-flex items-center gap-1.5 text-2xs text-cream-400">
          <span className="size-2 rounded-full bg-tide-500 animate-pulse-ring" aria-hidden="true" />
          Live
        </span>
      </header>

      <ol
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label={`${title} messages`}
        className="scrollbar-slim flex max-h-80 min-h-32 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 ? (
          <li className="my-auto text-center text-sm text-cream-500">{emptyLabel}</li>
        ) : (
          messages.map((message) => <ChatMessage key={message.id} message={message} />)
        )}
        {typingLabel ? (
          <li className="flex items-center gap-2 pl-10 text-xs text-cream-400" aria-live="polite">
            <span className="flex gap-1" aria-hidden="true">
              <span className="size-1.5 rounded-full bg-cream-400 animate-typing" />
              <span className="size-1.5 rounded-full bg-cream-400 animate-typing [animation-delay:150ms]" />
              <span className="size-1.5 rounded-full bg-cream-400 animate-typing [animation-delay:300ms]" />
            </span>
            {typingLabel}
          </li>
        ) : null}
      </ol>

      {onSend ? (
        <div className="relative border-t border-white/8 px-3 py-3">
          <ChatComposer onSend={onSend} disabled={disabled} />
        </div>
      ) : (
        <p className="border-t border-white/8 px-4 py-3 text-xs text-cream-500">
          {disabled ? 'Chat is read-only right now.' : 'Chat opens when you join the room.'}
        </p>
      )}
    </section>
  );
}
