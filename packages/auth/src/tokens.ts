import { randomBytes } from 'node:crypto';
import { hashSessionToken } from './session.js';

/**
 * Single-use tokens for email verification and password reset.
 * Like session tokens, only the SHA-256 hash is stored; the raw value exists only
 * in the email link.
 */
export const EMAIL_VERIFICATION_TTL_HOURS = 24;
export const PASSWORD_RESET_TTL_MINUTES = 60;

export interface GeneratedOpaqueToken {
  token: string;
  tokenHash: string;
}

export function generateOpaqueToken(bytes = 32): GeneratedOpaqueToken {
  const token = randomBytes(bytes).toString('base64url');
  return { token, tokenHash: hashSessionToken(token) };
}

export function expiryFromNow(minutes: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + minutes * 60 * 1000);
}

/** Double-submit CSRF token. Not secret at rest: it only has to match the cookie. */
export function generateCsrfToken(): string {
  return randomBytes(24).toString('base64url');
}
