import { describe, expect, it } from 'vitest';
import {
  ClientConfigError,
  ConfigError,
  apiUrl,
  loadClientConfig,
  loadServerConfig,
} from '../index.js';

const BASE_ENV = {
  DATABASE_URL: 'postgresql://kismet:secret@localhost:5432/kismet',
};

describe('loadServerConfig', () => {
  it('applies safe local defaults', () => {
    const config = loadServerConfig(BASE_ENV);
    expect(config.NODE_ENV).toBe('development');
    expect(config.API_PORT).toBe(4000);
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.CORS_ORIGINS).toEqual(['http://localhost:3000', 'http://localhost:3001']);
    expect(config.REDIS_URL).toBeUndefined();
    expect(config.TRUST_PROXY).toBe(false);
    expect(config.LIVEKIT_ENABLED).toBe(false);
  });

  it('parses strings, numbers, booleans and lists', () => {
    const config = loadServerConfig({
      ...BASE_ENV,
      NODE_ENV: 'test',
      API_PORT: '4100',
      CORS_ORIGINS: 'https://a.example, https://b.example/ ',
      TRUST_PROXY: 'true',
      REDIS_URL: 'redis://localhost:6379',
      RATE_LIMIT_MAX: '60',
      TURN_URLS: 'turn:localhost:3478?transport=udp',
      TURN_STATIC_AUTH_SECRET: 'a-very-long-local-secret',
      STUN_URLS: 'stun:localhost:3478',
    });
    expect(config.API_PORT).toBe(4100);
    expect(config.CORS_ORIGINS).toEqual(['https://a.example', 'https://b.example/']);
    expect(config.TRUST_PROXY).toBe(true);
    expect(config.REDIS_URL).toBe('redis://localhost:6379');
    expect(config.TURN_URLS).toEqual(['turn:localhost:3478?transport=udp']);
  });

  it('rejects a missing database URL without echoing values', () => {
    try {
      loadServerConfig({ API_PORT: 'abc', LOG_LEVEL: 'loud' });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const configError = error as ConfigError;
      expect(configError.issues.join('\n')).toMatch(/DATABASE_URL/);
      expect(configError.issues.join('\n')).toMatch(/API_PORT/);
      expect(configError.issues.join('\n')).toMatch(/LOG_LEVEL/);
      expect(configError.message).not.toContain('abc');
    }
  });

  it('validates URL formats', () => {
    expect(() => loadServerConfig({ ...BASE_ENV, DATABASE_URL: 'mysql://x' })).toThrow(
      /DATABASE_URL/,
    );
    expect(() => loadServerConfig({ ...BASE_ENV, REDIS_URL: 'http://x' })).toThrow(/REDIS_URL/);
    expect(() => loadServerConfig({ ...BASE_ENV, CORS_ORIGINS: 'not-a-url' })).toThrow(
      /CORS_ORIGINS/,
    );
    expect(() => loadServerConfig({ ...BASE_ENV, API_PORT: '70000' })).toThrow(/API_PORT/);
  });

  it('requires a TURN secret when TURN URLs are set', () => {
    expect(() => loadServerConfig({ ...BASE_ENV, TURN_URLS: 'turn:a:3478' })).toThrow(
      /TURN_STATIC_AUTH_SECRET/,
    );
    expect(() =>
      loadServerConfig({ ...BASE_ENV, TURN_URLS: 'turn:a:3478', TURN_STATIC_AUTH_SECRET: 'short' }),
    ).toThrow(/at least 16/);
  });

  it('requires LiveKit credentials when LiveKit is enabled', () => {
    expect(() => loadServerConfig({ ...BASE_ENV, LIVEKIT_ENABLED: 'true' })).toThrow(
      /LIVEKIT_URL is required/,
    );
    const config = loadServerConfig({
      ...BASE_ENV,
      LIVEKIT_ENABLED: 'true',
      LIVEKIT_URL: 'ws://localhost:7880',
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'devsecret-devsecret-devsecret-1234',
    });
    expect(config.LIVEKIT_ENABLED).toBe(true);
  });

  it('hardens production requirements', () => {
    expect(() => loadServerConfig({ ...BASE_ENV, NODE_ENV: 'production' })).toThrow(
      /IP_HASH_SECRET/,
    );
    expect(() =>
      loadServerConfig({
        ...BASE_ENV,
        NODE_ENV: 'production',
        IP_HASH_SECRET: 'x',
        CORS_ORIGINS: '*',
      }),
    ).toThrow(/Wildcard/);
    // Production must use a real email transport, and smtp needs a URL.
    expect(() =>
      loadServerConfig({
        ...BASE_ENV,
        NODE_ENV: 'production',
        IP_HASH_SECRET: 'x',
        CORS_ORIGINS: 'https://kismet.example',
      }),
    ).toThrow(/EMAIL_TRANSPORT/);
    expect(() =>
      loadServerConfig({
        ...BASE_ENV,
        NODE_ENV: 'production',
        IP_HASH_SECRET: 'x',
        CORS_ORIGINS: 'https://kismet.example',
        EMAIL_TRANSPORT: 'smtp',
      }),
    ).toThrow(/EMAIL_SMTP_URL/);
    const productionEnv = {
      ...BASE_ENV,
      NODE_ENV: 'production',
      IP_HASH_SECRET: 'x',
      CORS_ORIGINS: 'https://kismet.example',
      EMAIL_TRANSPORT: 'smtp',
      EMAIL_SMTP_URL: 'smtp://mail.example:587',
    };
    // Relay-only is the default, so production needs a TURN relay.
    expect(() => loadServerConfig(productionEnv)).toThrow(/TURN_URLS/);
    const config = loadServerConfig({
      ...productionEnv,
      TURN_URLS: 'turn:turn.kismet.example:3478?transport=udp',
      TURN_STATIC_AUTH_SECRET: 'a-very-long-local-secret',
    });
    expect(config.NODE_ENV).toBe('production');
    expect(config.ICE_TRANSPORT_POLICY).toBe('relay');
    // Operators can opt down to direct connections explicitly.
    const direct = loadServerConfig({ ...productionEnv, ICE_TRANSPORT_POLICY: 'all' });
    expect(direct.ICE_TRANSPORT_POLICY).toBe('all');
  });

  it('defaults to the relay-only ICE policy', () => {
    const config = loadServerConfig(BASE_ENV);
    expect(config.ICE_TRANSPORT_POLICY).toBe('relay');
    expect(
      loadServerConfig({ ...BASE_ENV, ICE_TRANSPORT_POLICY: 'all' }).ICE_TRANSPORT_POLICY,
    ).toBe('all');
  });
});

describe('loadClientConfig', () => {
  it('uses local defaults and strips trailing slashes', () => {
    expect(loadClientConfig({})).toEqual({
      VITE_API_URL: 'http://localhost:4000',
      VITE_WS_URL: '/socket.io',
      VITE_APP_VERSION: '0.1.0',
    });
    expect(loadClientConfig({ VITE_API_URL: 'https://api.kismet.example/' }).VITE_API_URL).toBe(
      'https://api.kismet.example',
    );
  });

  it('supports an empty base for same-origin deployments behind a reverse proxy', () => {
    const config = loadClientConfig({ VITE_API_URL: '  ', VITE_WS_URL: '' });
    expect(config.VITE_API_URL).toBe('');
    expect(apiUrl(config, '/api/v1/health')).toBe('/api/v1/health');
  });

  it('builds API URLs from the base', () => {
    const config = loadClientConfig({});
    expect(apiUrl(config, 'api/v1/health')).toBe('http://localhost:4000/api/v1/health');
  });

  it('rejects invalid URLs', () => {
    expect(() => loadClientConfig({ VITE_API_URL: 'ftp://x' })).toThrow(ClientConfigError);
    expect(() => loadClientConfig({ VITE_WS_URL: 'http://x' })).toThrow(ClientConfigError);
  });
});
