import { LIMITS } from '@kismet/shared';

/**
 * Baseline password policy. NIST-style: length matters most, no forced character
 * classes, but block common passwords and passwords built from account identifiers.
 */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '1234567890',
  '12345678910',
  'password12',
  'password123',
  'password1234',
  'qwertyuiop',
  'qwerty12345',
  'letmein123',
  'welcome123',
  'iloveyou12',
  'admin12345',
  'abc1234567',
  'kismet1234',
  'kismetpass',
  'changeme12',
  'football12',
  'baseball12',
  'monkey1234',
  'dragon1234',
  'sunshine12',
]);

export type PasswordPolicyFailure =
  'TOO_SHORT' | 'TOO_LONG' | 'COMMON_PASSWORD' | 'CONTAINS_IDENTIFIER';

export interface PasswordPolicyContext {
  email?: string;
  username?: string;
  displayName?: string;
}

export interface PasswordPolicyResult {
  ok: boolean;
  failures: PasswordPolicyFailure[];
}

export function validatePasswordPolicy(
  password: string,
  context: PasswordPolicyContext = {},
): PasswordPolicyResult {
  const failures: PasswordPolicyFailure[] = [];
  const normalized = password.normalize('NFKC');

  if (normalized.length < LIMITS.passwordMin) failures.push('TOO_SHORT');
  if (normalized.length > LIMITS.passwordMax) failures.push('TOO_LONG');
  if (COMMON_PASSWORDS.has(normalized.toLowerCase())) failures.push('COMMON_PASSWORD');

  const identifiers = [
    context.username,
    context.email?.split('@')[0],
    context.displayName,
    context.displayName?.replace(/\s+/g, ''),
  ]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length >= 4);

  const lowered = normalized.toLowerCase();
  if (identifiers.some((identifier) => lowered.includes(identifier))) {
    failures.push('CONTAINS_IDENTIFIER');
  }

  return { ok: failures.length === 0, failures };
}
