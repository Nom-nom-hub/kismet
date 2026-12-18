import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS_POLICY,
  REDACT_PATHS,
  hashIp,
  isOriginAllowed,
  redactObject,
  requestLogFields,
  responseLogFields,
} from '../index.js';

describe('isOriginAllowed', () => {
  const allowed = ['http://localhost:3000', 'https://kismet.example'];

  it('allows exact origins, ignoring paths and trailing slashes', () => {
    expect(isOriginAllowed('http://localhost:3000', allowed)).toBe(true);
    expect(isOriginAllowed('https://kismet.example/', allowed)).toBe(true);
  });

  it('rejects other origins, lookalikes and junk', () => {
    expect(isOriginAllowed('http://localhost:3001', allowed)).toBe(false);
    expect(isOriginAllowed('https://kismet.example.evil.com', allowed)).toBe(false);
    expect(isOriginAllowed('null', allowed)).toBe(false);
    expect(isOriginAllowed(undefined, allowed)).toBe(false);
    expect(isOriginAllowed('not a url', allowed)).toBe(false);
  });

  it('supports an explicit wildcard entry', () => {
    expect(isOriginAllowed('https://anything.example', ['*'])).toBe(true);
  });
});

describe('hashIp', () => {
  it('is deterministic, keyed and non-reversible-looking', () => {
    const a = hashIp('203.0.113.5', 'secret-1');
    const b = hashIp('203.0.113.5', 'secret-1');
    const c = hashIp('203.0.113.5', 'secret-2');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain('203');
  });

  it('requires a secret', () => {
    expect(() => hashIp('127.0.0.1', '')).toThrow(/secret/);
  });
});

describe('log redaction', () => {
  it('covers the core credential fields', () => {
    expect(REDACT_PATHS).toContain('req.headers.authorization');
    expect(REDACT_PATHS).toContain('req.headers.cookie');
    expect(REDACT_PATHS).toContain('*.password');
    expect(REDACT_PATHS).toContain('*.token');
  });

  it('redacts sensitive keys recursively and leaves safe data alone', () => {
    const input = {
      user: { name: 'Mira', email: 'mira@example.com', password: 'hunter2', token: 'abc' },
      nested: [{ apiKey: 'k', note: 'ok' }],
      count: 3,
    };
    const output = redactObject(input);
    expect(output.user).toEqual({
      name: 'Mira',
      email: '[REDACTED]',
      password: '[REDACTED]',
      token: '[REDACTED]',
    });
    expect(output.nested[0]).toEqual({ apiKey: '[REDACTED]', note: 'ok' });
    expect(output.count).toBe(3);
  });
});

describe('safe request log fields', () => {
  it('drops query strings, IP addresses, cookies and headers', () => {
    const fields = requestLogFields({
      method: 'POST',
      url: '/api/v1/me?token=secret&email=mira@example.com',
      headers: {
        host: 'kismet.example',
        cookie: 'kismet_session=abc',
        'x-forwarded-for': '203.0.113.9',
      },
    });
    expect(fields).toEqual({ method: 'POST', url: '/api/v1/me', host: 'kismet.example' });
    expect(JSON.stringify(fields)).not.toContain('secret');
    expect(JSON.stringify(fields)).not.toContain('203.0.113.9');
    expect(JSON.stringify(fields)).not.toContain('kismet_session');
    expect(responseLogFields({ statusCode: 201 })).toEqual({ statusCode: 201 });
  });
});

describe('permissions policy', () => {
  it('allows camera and microphone for self only and denies the rest', () => {
    expect(PERMISSIONS_POLICY).toContain('camera=(self)');
    expect(PERMISSIONS_POLICY).toContain('microphone=(self)');
    expect(PERMISSIONS_POLICY).toContain('geolocation=()');
  });
});
