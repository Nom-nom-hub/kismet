import type { BadgeTone } from '@kismet/ui';

const DATE_TIME = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const DATE_ONLY = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_TIME.format(date);
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return DATE_ONLY.format(date);
}

export function humanize(value: string | null | undefined): string {
  if (!value) return '—';
  const text = value.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortId(value: string | null | undefined, length = 8): string {
  if (!value) return '—';
  return value.length > length ? value.slice(0, length) : value;
}

export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${count} ${count === 1 ? singular : (pluralForm ?? `${singular}s`)}`;
}

export function statusTone(status: string | null | undefined): BadgeTone {
  switch (status) {
    case 'open':
    case 'submitted':
    case 'urgent':
    case 'high':
      return 'warning';
    case 'triaged':
    case 'investigating':
    case 'under_review':
      return 'iris';
    case 'escalated':
    case 'suspended':
    case 'ban':
    case 'banned':
    case 'suspension':
    case 'cancelled':
    case 'dismissed':
    case 'overturned':
    case 'lifted':
      return 'danger';
    case 'actioned':
    case 'upheld':
    case 'active':
    case 'live':
    case 'resolved':
      return 'tide';
    case 'closed':
    case 'ended':
    case 'archived':
    case 'expired':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function restrictionTone(type: string): BadgeTone {
  switch (type) {
    case 'warning':
      return 'warning';
    case 'feature_restriction':
      return 'iris';
    case 'suspension':
    case 'ban':
      return 'danger';
    default:
      return 'neutral';
  }
}

/** Transitions offered in the case workspace; the server enforces the real state machine. */
export function nextStatuses(status: string): string[] {
  switch (status) {
    case 'open':
      return ['triaged', 'investigating', 'escalated'];
    case 'triaged':
      return ['investigating', 'escalated'];
    case 'investigating':
      return ['escalated', 'actioned'];
    case 'escalated':
      return ['investigating', 'actioned'];
    default:
      return [];
  }
}

export function summarizeMetadata(metadata: Record<string, unknown>): string {
  const entries = Object.entries(metadata).filter(
    ([, value]) => value !== null && value !== undefined && value !== '',
  );
  if (entries.length === 0) return '—';
  return entries
    .slice(0, 4)
    .map(([key, value]) => {
      const text =
        typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
          ? String(value)
          : JSON.stringify(value);
      return `${key}: ${text.length > 48 ? `${text.slice(0, 45)}…` : text}`;
    })
    .join(' · ');
}
