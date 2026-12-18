import type { EventSummary, PersonSummary, RsvpChoice } from '@kismet/shared';

export function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

export function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}

export function decodeCursor(
  cursor: string | undefined | null,
): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!createdAt || !id) return null;
    if (Number.isNaN(new Date(createdAt).getTime())) return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}

export function toIsoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

export interface EventRow {
  id: string;
  title: string;
  description: string;
  roomId: string | null;
  createdById: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
  timezone: string;
  visibility: 'public' | 'community' | 'invite_only';
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  capacity: number | null;
  cancelledAt: Date | string | null;
  createdAt: Date | string;
  roomName: string | null;
  roomVisibility: 'public' | 'private' | 'invite_only' | null;
  hostUsername: string | null;
  hostDisplayName: string | null;
  hostAvatarUrl: string | null;
  goingCount: number;
  interestedCount: number;
  myRsvp: string | null;
  isRoomManager: boolean;
}

export function mapEventRow(row: EventRow, meId: string | null): EventSummary {
  const startsAt = new Date(row.startsAt);
  const endsAt = new Date(row.endsAt);
  const now = Date.now();
  const host: PersonSummary | null =
    row.createdById && row.hostUsername && row.hostDisplayName
      ? {
          id: row.createdById,
          username: row.hostUsername,
          displayName: row.hostDisplayName,
          avatarUrl: row.hostAvatarUrl,
          onlineStatus: null,
        }
      : null;
  const myRsvp: RsvpChoice | null =
    row.myRsvp === 'going' || row.myRsvp === 'interested' || row.myRsvp === 'not_going'
      ? row.myRsvp
      : null;
  const active = row.status !== 'cancelled' && row.status !== 'ended';
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    roomId: row.roomId,
    room:
      row.roomId && row.roomName && row.roomVisibility
        ? { id: row.roomId, name: row.roomName, visibility: row.roomVisibility }
        : null,
    host,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    durationMinutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60000),
    timezone: row.timezone,
    capacity: row.capacity,
    visibility: row.visibility,
    status: row.status,
    isLive: active && startsAt.getTime() <= now && endsAt.getTime() > now,
    goingCount: Number(row.goingCount) || 0,
    interestedCount: Number(row.interestedCount) || 0,
    myRsvp,
    canManage: Boolean(meId && (row.createdById === meId || row.isRoomManager === true)),
    cancelledAt: toIsoOrNull(row.cancelledAt),
    createdAt: toIso(row.createdAt),
  };
}
