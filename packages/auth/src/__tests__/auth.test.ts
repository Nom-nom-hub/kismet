import { describe, expect, it } from 'vitest';
import {
  ARGON2_PARAMS,
  constantTimeEqualHex,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  passwordNeedsRehash,
  sessionExpiry,
  validatePasswordPolicy,
  verifyPassword,
} from '../index.js';

const STRONG = 'quiet-harbor-lantern-42';

describe('password hashing', () => {
  it('produces an argon2id PHC string and verifies the right password', async () => {
    const encoded = await hashPassword(STRONG);
    expect(encoded.startsWith('$argon2id$v=19$')).toBe(true);
    expect(encoded).not.toContain(STRONG);
    expect(ARGON2_PARAMS.memoryCost).toBe(19456);
    expect(await verifyPassword(encoded, STRONG)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const encoded = await hashPassword(STRONG);
    expect(await verifyPassword(encoded, 'wrong-password-123')).toBe(false);
  });

  it('returns false for malformed hashes instead of throwing', async () => {
    expect(await verifyPassword('not-a-hash', STRONG)).toBe(false);
    expect(await verifyPassword('', STRONG)).toBe(false);
  });

  it('salts each hash so the same password gives different output', async () => {
    const [a, b] = await Promise.all([hashPassword(STRONG), hashPassword(STRONG)]);
    expect(a).not.toBe(b);
  });

  it('flags hashes made with weaker parameters for rehash', async () => {
    const strong = await hashPassword(STRONG);
    expect(passwordNeedsRehash(strong)).toBe(false);

    const weak = await hashPassword(STRONG, { memoryCost: 4096, timeCost: 1 });
    expect(passwordNeedsRehash(weak)).toBe(true);
    expect(passwordNeedsRehash('garbage')).toBe(true);
  });
});

describe('password policy', () => {
  it('accepts a long passphrase', () => {
    expect(validatePasswordPolicy(STRONG)).toEqual({ ok: true, failures: [] });
  });

  it('rejects short and over-long passwords', () => {
    expect(validatePasswordPolicy('short').failures).toContain('TOO_SHORT');
    expect(validatePasswordPolicy('x'.repeat(129)).failures).toContain('TOO_LONG');
  });

  it('rejects common passwords regardless of case', () => {
    expect(validatePasswordPolicy('Password123').failures).toContain('COMMON_PASSWORD');
  });

  it('rejects passwords that contain the username, display name or email local part', () => {
    expect(
      validatePasswordPolicy('xx-tessagrace-xx', { username: 'tessagrace' }).failures,
    ).toContain('CONTAINS_IDENTIFIER');
    expect(
      validatePasswordPolicy('hello Tessa Grace 99', { displayName: 'Tessa Grace' }).failures,
    ).toContain('CONTAINS_IDENTIFIER');
    expect(
      validatePasswordPolicy('mira.lane.2026!', { email: 'mira.lane@example.com' }).failures,
    ).toContain('CONTAINS_IDENTIFIER');
  });

  it('does not flag short identifiers that could occur by chance', () => {
    expect(validatePasswordPolicy('ocean-drift-2026', { username: 'oak' }).ok).toBe(true);
  });
});

describe('session tokens', () => {
  it('generates a 256-bit token and stores only its hash', () => {
    const { token, tokenHash } = generateSessionToken();
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).toBe(hashSessionToken(token));
    expect(tokenHash).not.toBe(token);
  });

  it('generates unique tokens', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => generateSessionToken().token));
    expect(tokens.size).toBe(50);
  });

  it('compares hex digests in constant time and rejects mismatched input', () => {
    const a = hashSessionToken('token-a');
    const b = hashSessionToken('token-b');
    expect(constantTimeEqualHex(a, a)).toBe(true);
    expect(constantTimeEqualHex(a, b)).toBe(false);
    expect(constantTimeEqualHex(a, a.slice(0, 10))).toBe(false);
    expect(constantTimeEqualHex('', '')).toBe(false);
  });

  it('computes expiry from the TTL', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    expect(sessionExpiry(now, 30).toISOString()).toBe('2026-01-31T00:00:00.000Z');
  });
});
