import { hash, parseOptions, verify } from '@node-rs/argon2';
import type { Options } from '@node-rs/argon2';

/**
 * OWASP Password Storage Cheat Sheet baseline for Argon2id:
 * 19 MiB memory, 2 iterations, 1 lane, 32-byte output, 16-byte salt, version 0x13.
 *
 * The numeric values stand in for the `Algorithm` and `Version` const enums from
 * @node-rs/argon2, because ambient const enums cannot be used with isolatedModules.
 */
export const ARGON2ID_ALGORITHM = 2;
export const ARGON2_VERSION = 1;

export const ARGON2_PARAMS = {
  algorithm: ARGON2ID_ALGORITHM,
  version: ARGON2_VERSION,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const satisfies Options;

/** Hashes a password with Argon2id and returns an encoded PHC string. */
export async function hashPassword(password: string, options?: Options): Promise<string> {
  return hash(password, { ...ARGON2_PARAMS, ...options });
}

/** Verifies a password against an encoded Argon2 hash. Never throws on a bad hash format. */
export async function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  try {
    return await verify(encodedHash, password);
  } catch {
    return false;
  }
}

/**
 * True when a stored hash was made with weaker/older parameters and should be
 * replaced after the next successful login.
 */
export function passwordNeedsRehash(encodedHash: string): boolean {
  try {
    const parsed = parseOptions(encodedHash);
    return !(
      Number(parsed.algorithm) === ARGON2ID_ALGORITHM &&
      Number(parsed.version) === ARGON2_VERSION &&
      parsed.memoryCost >= ARGON2_PARAMS.memoryCost &&
      parsed.timeCost >= ARGON2_PARAMS.timeCost &&
      parsed.parallelism >= ARGON2_PARAMS.parallelism &&
      parsed.outputLen >= ARGON2_PARAMS.outputLen
    );
  } catch {
    return true;
  }
}
