import { createHmac } from 'node:crypto';

export * from './redaction.js';

/**
 * Permissions-Policy header for the web apps. Kismet needs camera and microphone
 * (for video), nothing else. Helmet does not set this header, so the API adds it
 * and the reverse proxy mirrors it for static apps.
 */
export const PERMISSIONS_POLICY = [
  'camera=(self)',
  'microphone=(self)',
  'display-capture=(self)',
  'fullscreen=(self)',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'browsing-topics=()',
].join(', ');

/**
 * Exact-origin allowlist check for CORS and Socket.IO handshakes.
 * Requests without an Origin header (same-origin navigations, curl, health probes)
 * are handled by the caller; this function only answers "is this origin allowed?".
 */
export function isOriginAllowed(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) return false;
  let normalized: string;
  try {
    normalized = new URL(origin).origin;
  } catch {
    return false;
  }
  return allowedOrigins.some((allowed) => {
    if (allowed === '*') return true;
    try {
      return new URL(allowed).origin === normalized;
    } catch {
      return false;
    }
  });
}

/**
 * Privacy-preserving IP identifier for logs/audit trails: HMAC-SHA256(secret, ip)
 * truncated to 32 hex chars. Rotating the secret makes old hashes unlinkable.
 */
export function hashIp(ip: string, secret: string): string {
  if (!secret) throw new Error('hashIp requires a non-empty secret');
  return createHmac('sha256', secret)
    .update(ip.trim().toLowerCase(), 'utf8')
    .digest('hex')
    .slice(0, 32);
}
