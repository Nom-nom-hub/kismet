import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ICE_TRANSPORT_POLICY,
  buildIceServers,
  generateTurnCredentials,
  resolveIceTransportPolicy,
} from '../index.js';

describe('buildIceServers', () => {
  it('returns no servers when nothing is configured', () => {
    expect(buildIceServers({})).toEqual([]);
  });

  it('deduplicates STUN URLs and keeps TURN separate with credentials', () => {
    const servers = buildIceServers({
      stunUrls: ['stun:stun.example:3478', ' stun:stun.example:3478 ', ''],
      turnUrls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:5349?transport=tcp'],
      turnUsername: 'user',
      turnCredential: 'pass',
    });
    expect(servers).toEqual([
      { urls: ['stun:stun.example:3478'] },
      {
        urls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:5349?transport=tcp'],
        username: 'user',
        credential: 'pass',
      },
    ]);
  });

  it('refuses TURN URLs without credentials', () => {
    expect(() => buildIceServers({ turnUrls: ['turn:turn.example:3478'] })).toThrow(
      /username and a credential/,
    );
    expect(() =>
      buildIceServers({ turnUrls: ['turn:turn.example:3478'], turnUsername: 'user' }),
    ).toThrow(/credential/);
  });
});

describe('relay policy', () => {
  it('defaults to relay and only allows all candidates when asked', () => {
    expect(DEFAULT_ICE_TRANSPORT_POLICY).toBe('relay');
    expect(resolveIceTransportPolicy(undefined)).toBe('relay');
    expect(resolveIceTransportPolicy('relay')).toBe('relay');
    expect(resolveIceTransportPolicy('all')).toBe('all');
    expect(resolveIceTransportPolicy('ALL')).toBe('relay');
    expect(resolveIceTransportPolicy('nonsense')).toBe('relay');
  });
});

describe('generateTurnCredentials', () => {
  it('matches the coturn REST API HMAC-SHA1 format', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    const creds = generateTurnCredentials({
      secret: 'top-secret',
      ttlSeconds: 3600,
      now,
      label: 'user-42',
    });
    const expectedExpiry = Math.floor(now.getTime() / 1000) + 3600;
    expect(creds.username).toBe(`${expectedExpiry}:user-42`);
    expect(creds.credential).toBe(
      createHmac('sha1', 'top-secret').update(creds.username).digest('base64'),
    );
    expect(creds.expiresAt.toISOString()).toBe('2026-01-01T01:00:00.000Z');
  });

  it('sanitizes the label and falls back when empty', () => {
    const now = new Date('2026-01-01T00:00:00.000Z');
    expect(generateTurnCredentials({ secret: 's', now, label: 'a:b c!' }).username).toMatch(
      /:abc$/,
    );
    expect(generateTurnCredentials({ secret: 's', now, label: ':::' }).username).toMatch(
      /:kismet$/,
    );
  });

  it('validates the secret and TTL bounds', () => {
    expect(() => generateTurnCredentials({ secret: '' })).toThrow(/secret/);
    expect(() => generateTurnCredentials({ secret: 's', ttlSeconds: 0 })).toThrow(/TTL/);
    expect(() => generateTurnCredentials({ secret: 's', ttlSeconds: 90000 })).toThrow(/TTL/);
  });
});
