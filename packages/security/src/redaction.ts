/**
 * Paths that must never reach structured logs. Used by the API's pino logger.
 * The list errs on the side of redaction: a missing log field is cheaper than a leaked secret.
 */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["proxy-authorization"]',
  'res.headers["set-cookie"]',
  'password',
  'newPassword',
  'currentPassword',
  'token',
  'accessToken',
  'refreshToken',
  'sessionToken',
  'secret',
  'apiKey',
  '*.password',
  '*.newPassword',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.email',
  '*.dateOfBirth',
];

/** Replaces sensitive keys in an arbitrary object. Defensive fallback for code that logs ad hoc objects. */
const SENSITIVE_KEY =
  /pass(word)?|token|secret|api[-_]?key|authorization|cookie|email|date[-_]?of[-_]?birth/i;

export function redactObject<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1)) as unknown as T;
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    output[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redactObject(entry, depth + 1);
  }
  return output as T;
}
