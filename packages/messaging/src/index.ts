import { LIMITS } from '@kismet/shared';

/**
 * Messaging primitives used by the chat composer, the API and (later) Socket.IO delivery.
 * DM persistence and realtime delivery land in Phase 5.
 */
export type MessageBodyError = 'EMPTY' | 'TOO_LONG';

export type MessageBodyResult =
  { ok: true; value: string } | { ok: false; error: MessageBodyError };

/** Removes C0 control characters except tab (0x09) and newline (0x0A), plus DEL (0x7F). */
function stripControlChars(value: string): string {
  let result = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    const isDisallowedControl =
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    if (!isDisallowedControl) result += char;
  }
  return result;
}

/**
 * Normalizes human-entered chat text without changing its meaning:
 * Unicode NFC, LF line endings, no control characters, no trailing spaces,
 * at most one blank line in a row, and a length check in Unicode code points.
 */
export function normalizeMessageBody(raw: string): MessageBodyResult {
  const normalized = raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(stripControlChars)
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (normalized.length === 0) return { ok: false, error: 'EMPTY' };
  if ([...normalized].length > LIMITS.messageBodyMax) return { ok: false, error: 'TOO_LONG' };
  return { ok: true, value: normalized };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stable key for a 1:1 conversation, independent of who starts it.
 * Stored in `conversations.direct_key` with a UNIQUE constraint so two DMs
 * between the same people can never be created.
 */
export function directConversationKey(userA: string, userB: string): string {
  if (!UUID_PATTERN.test(userA) || !UUID_PATTERN.test(userB)) {
    throw new Error('directConversationKey expects two UUIDs');
  }
  const a = userA.toLowerCase();
  const b = userB.toLowerCase();
  if (a === b) throw new Error('A user cannot start a direct conversation with themselves');
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
