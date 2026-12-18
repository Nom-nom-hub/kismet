import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Opaque session tokens. The raw token is sent to the client once (HttpOnly cookie
 * in Phase 2); only its SHA-256 hash is stored in `sessions.token_hash`.
 * A 32-byte random token has 256 bits of entropy, so a fast hash is sufficient.
 */
export const SESSION_TOKEN_BYTES = 32;
export const SESSION_TTL_DAYS = 30;

export interface GeneratedSessionToken {
  token: string;
  tokenHash: string;
}

export function generateSessionToken(): GeneratedSessionToken {
  const token = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: hashSessionToken(token) };
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Constant-time comparison for equal-length hex digests. */
export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  if (left.length === 0 || left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function sessionExpiry(now: Date = new Date(), ttlDays: number = SESSION_TTL_DAYS): Date {
  return new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
}
