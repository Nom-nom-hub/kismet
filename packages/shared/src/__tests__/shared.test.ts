import { describe, expect, it } from 'vitest';
import {
  ADULT_AGE_YEARS,
  BRAND,
  ERROR_CODES,
  HTTP_STATUS_BY_ERROR_CODE,
  LIMITS,
  PAGINATION,
  RESERVED_USERNAMES,
  USERNAME_PATTERN,
  errorEnvelope,
  isErrorEnvelope,
  successEnvelope,
} from '../index.js';

describe('brand', () => {
  it('keeps the approved name and tagline', () => {
    expect(BRAND.name).toBe('Kismet');
    expect(BRAND.tagline).toBe('Meet someone new. Stay for the people.');
    expect(BRAND.themeColor).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('envelopes', () => {
  it('wraps success data, with optional meta', () => {
    expect(successEnvelope({ id: 1 })).toEqual({ data: { id: 1 } });
    expect(successEnvelope([1, 2], { total: 2 })).toEqual({ data: [1, 2], meta: { total: 2 } });
  });

  it('builds an error envelope and omits empty optional fields', () => {
    expect(errorEnvelope({ code: ERROR_CODES.NOT_FOUND, message: 'Missing' })).toEqual({
      error: { code: 'NOT_FOUND', message: 'Missing' },
    });
    const full = errorEnvelope({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Invalid input',
      details: [{ path: 'username', message: 'Too short' }],
      requestId: 'req-1',
    });
    expect(full.error.requestId).toBe('req-1');
    expect(isErrorEnvelope(full)).toBe(true);
  });

  it('rejects non-envelope values', () => {
    expect(isErrorEnvelope(null)).toBe(false);
    expect(isErrorEnvelope({ data: {} })).toBe(false);
    expect(isErrorEnvelope({ error: { code: 1 } })).toBe(false);
  });
});

describe('error codes', () => {
  it('maps every error code to a 4xx/5xx status', () => {
    for (const code of Object.values(ERROR_CODES)) {
      const status = HTTP_STATUS_BY_ERROR_CODE[code];
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(600);
    }
  });
});

describe('limits', () => {
  it('keeps a coherent username policy', () => {
    expect(LIMITS.usernameMin).toBe(3);
    expect(USERNAME_PATTERN.test('a'.repeat(LIMITS.usernameMin))).toBe(true);
    expect(USERNAME_PATTERN.test('a'.repeat(LIMITS.usernameMax))).toBe(true);
    expect(USERNAME_PATTERN.test('a'.repeat(LIMITS.usernameMax + 1))).toBe(false);
    expect(RESERVED_USERNAMES.has('admin')).toBe(true);
  });

  it('keeps pagination bounds sane', () => {
    expect(PAGINATION.defaultLimit).toBeLessThanOrEqual(PAGINATION.maxLimit);
    expect(ADULT_AGE_YEARS).toBe(18);
  });
});
