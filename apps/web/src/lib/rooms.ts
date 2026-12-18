import type { RoomRole } from '@kismet/shared';

export function formatDateTime(iso: string, timezone?: string): string {
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = then - Date.now();
  const abs = Math.abs(diff);
  const minutes = Math.round(abs / 60000);
  const hours = Math.round(abs / 3600000);
  const days = Math.round(abs / 86400000);
  const unit = minutes < 60 ? `${minutes || 1} min` : hours < 48 ? `${hours} h` : `${days} d`;
  return diff >= 0 ? `in ${unit}` : `${unit} ago`;
}

export function roleLabel(role: RoomRole | string | null | undefined): string {
  switch (role) {
    case 'host':
      return 'Host';
    case 'co_host':
      return 'Co-host';
    case 'moderator':
      return 'Moderator';
    default:
      return 'Participant';
  }
}

export function visibilityLabel(visibility: string): string {
  switch (visibility) {
    case 'public':
      return 'Public';
    case 'private':
      return 'Private';
    case 'invite_only':
      return 'Invite only';
    default:
      return visibility;
  }
}

export function joinPolicyLabel(policy: string): string {
  switch (policy) {
    case 'open':
      return 'Open to join';
    case 'approval':
      return 'Approval required';
    case 'invite_only':
      return 'Invite only';
    default:
      return policy;
  }
}

export function rsvpLabel(status: string | null | undefined): string {
  switch (status) {
    case 'going':
      return 'Going';
    case 'interested':
      return 'Interested';
    case 'not_going':
      return 'Declined';
    default:
      return 'No reply';
  }
}

export function toIsoFromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function splitTags(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 8);
}

export function toLocalDateTimeInput(date: Date): string {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

export function defaultEventStartInput(): string {
  const start = new Date(Date.now() + 24 * 3600_000);
  start.setMinutes(0, 0, 0);
  return toLocalDateTimeInput(start);
}

export function localTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
