import { z } from 'zod';

/**
 * Server configuration loader. Reads environment variables once, validates them,
 * and fails fast with a readable error that names variables but never echoes values.
 */
const csvOfUrls = (label: string, fallback = '') =>
  z
    .string()
    .optional()
    .transform((value) =>
      (value ?? fallback)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .superRefine((values, ctx) => {
      for (const value of values) {
        if (value === '*') continue;
        try {
          const url = new URL(value);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
        } catch {
          ctx.addIssue({ code: 'custom', message: `${label} entries must be http(s) URLs or "*"` });
        }
      }
    });

const csvOfStrings = z
  .string()
  .optional()
  .transform((value) =>
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const booleanFromString = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', 'yes', 'no'])
    .optional()
    .transform((value) =>
      value === undefined ? fallback : value === 'true' || value === '1' || value === 'yes',
    );

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim() !== '' ? value.trim() : undefined));

const baseServerConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  APP_VERSION: z.string().min(1).max(64).default('0.0.0'),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((value) => /^postgres(ql)?:\/\//.test(value), 'DATABASE_URL must be a postgres:// URL'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).max(60000).default(5000),
  DB_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(30000),

  REDIS_URL: optionalString.refine(
    (value) => value === undefined || /^rediss?:\/\//.test(value),
    'REDIS_URL must be a redis:// or rediss:// URL',
  ),

  CORS_ORIGINS: csvOfUrls('CORS_ORIGINS', 'http://localhost:3000,http://localhost:3001'),
  TRUST_PROXY: booleanFromString(false),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(300),
  RATE_LIMIT_WINDOW: z.string().min(2).max(32).default('1 minute'),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),

  /** Key for HMAC-hashing IP addresses before they reach logs or audit rows. */
  IP_HASH_SECRET: optionalString,

  STUN_URLS: csvOfStrings,
  TURN_URLS: csvOfStrings,
  TURN_STATIC_AUTH_SECRET: optionalString,
  TURN_CREDENTIAL_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
  ICE_TRANSPORT_POLICY: z.enum(['all', 'relay']).default('relay'),

  LIVEKIT_ENABLED: booleanFromString(false),
  LIVEKIT_URL: optionalString,
  LIVEKIT_API_KEY: optionalString,
  LIVEKIT_API_SECRET: optionalString,

  /** Lead time for event reminder notifications (minutes). */
  EVENT_REMINDER_LEAD_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  /**
   * Age assurance adapter. `none` is the honest default: no check is configured and
   * the app never claims verification. `test` is a deterministic dev/test adapter only.
   */
  AGE_ASSURANCE_PROVIDER: z.enum(['none', 'test']).default('none'),

  /** Public URL of the member web app. Used to build links in verification and reset emails. */
  APP_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  COOKIE_DOMAIN: optionalString,
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(525600).default(1440),

  /** Admin console sessions are separate from member sessions and shorter lived. */
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(12),
  ADMIN_SESSION_IDLE_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),

  /** Email adapter: `console` logs messages locally; `smtp` sends through EMAIL_SMTP_URL. */
  EMAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
  EMAIL_FROM: z.string().min(3).max(200).default('Kismet <no-reply@kismet.local>'),
  EMAIL_SMTP_URL: optionalString,

  /** Local-disk storage root for uploaded avatars. */
  UPLOAD_DIR: z.string().min(1).max(500).default('./data/uploads'),

  /** Matchmaking queue and match lifecycle (seconds unless noted). */
  MATCHMAKING_QUEUE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
  MATCHMAKING_NO_MATCH_NOTICE_SECONDS: z.coerce.number().int().min(1).max(600).default(20),
  MATCHMAKING_WIDEN_AFTER_SECONDS: z.coerce.number().int().min(1).max(600).default(20),
  MATCHMAKING_DISCONNECT_GRACE_SECONDS: z.coerce.number().int().min(1).max(120).default(15),
  MATCHMAKING_MATCH_TTL_SECONDS: z.coerce.number().int().min(10).max(86400).default(3600),
  MATCHMAKING_SKIP_DAILY_LIMIT: z.coerce.number().int().min(0).max(1000).default(50),
  MATCHMAKING_AVOID_WINDOW_MINUTES: z.coerce.number().int().min(0).max(43200).default(120),
  MATCHMAKING_AVOID_ESCALATION_HOURS: z.coerce.number().int().min(0).max(8760).default(168),
  MATCHMAKING_AVG_MATCH_SECONDS: z.coerce.number().int().min(1).max(600).default(15),

  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(10),
  AUTH_RATE_LIMIT_WINDOW: z.string().min(2).max(32).default('15 minutes'),

  /** Per-account sign-in backoff after repeated failed passwords (Phase 10). */
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(2).max(100).default(5),
  LOGIN_BACKOFF_BASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  LOGIN_BACKOFF_MAX_SECONDS: z.coerce.number().int().min(1).max(86400).default(900),

  /** Optional service hooks for operations (Phase 10). No vendor is bundled. */
  METRICS_TOKEN: optionalString,
  ERROR_TRACKING_WEBHOOK_URL: optionalString.refine(
    (value) => value === undefined || /^https?:\/\//.test(value),
    'ERROR_TRACKING_WEBHOOK_URL must be an http(s) URL',
  ),
});

export const serverConfigSchema = baseServerConfigSchema.superRefine((config, ctx) => {
  if (config.NODE_ENV === 'production' && !config.IP_HASH_SECRET) {
    ctx.addIssue({
      code: 'custom',
      path: ['IP_HASH_SECRET'],
      message: 'IP_HASH_SECRET is required in production',
    });
  }
  if (config.CORS_ORIGINS.includes('*') && config.NODE_ENV === 'production') {
    ctx.addIssue({
      code: 'custom',
      path: ['CORS_ORIGINS'],
      message: 'Wildcard CORS_ORIGINS is not allowed in production',
    });
  }
  if (config.TURN_URLS.length > 0) {
    if (!config.TURN_STATIC_AUTH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['TURN_STATIC_AUTH_SECRET'],
        message: 'TURN_STATIC_AUTH_SECRET is required when TURN_URLS is set',
      });
    } else if (config.TURN_STATIC_AUTH_SECRET.length < 16) {
      ctx.addIssue({
        code: 'custom',
        path: ['TURN_STATIC_AUTH_SECRET'],
        message: 'TURN_STATIC_AUTH_SECRET must be at least 16 characters',
      });
    }
  }
  if (config.NODE_ENV === 'production' && config.AGE_ASSURANCE_PROVIDER === 'test') {
    ctx.addIssue({
      code: 'custom',
      path: ['AGE_ASSURANCE_PROVIDER'],
      message: 'The test age-assurance adapter is not allowed in production',
    });
  }
  if (config.EMAIL_TRANSPORT === 'smtp' && !config.EMAIL_SMTP_URL) {
    ctx.addIssue({
      code: 'custom',
      path: ['EMAIL_SMTP_URL'],
      message: 'EMAIL_SMTP_URL is required when EMAIL_TRANSPORT=smtp',
    });
  }
  if (config.NODE_ENV === 'production' && config.EMAIL_TRANSPORT !== 'smtp') {
    ctx.addIssue({
      code: 'custom',
      path: ['EMAIL_TRANSPORT'],
      message: 'EMAIL_TRANSPORT must be smtp in production (console transport never delivers mail)',
    });
  }
  if (
    config.ICE_TRANSPORT_POLICY === 'relay' &&
    config.TURN_URLS.length === 0 &&
    config.NODE_ENV === 'production'
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['TURN_URLS'],
      message: 'TURN_URLS is required when ICE_TRANSPORT_POLICY=relay in production',
    });
  }
  if (config.LOGIN_BACKOFF_BASE_SECONDS > config.LOGIN_BACKOFF_MAX_SECONDS) {
    ctx.addIssue({
      code: 'custom',
      path: ['LOGIN_BACKOFF_BASE_SECONDS'],
      message: 'LOGIN_BACKOFF_BASE_SECONDS must not exceed LOGIN_BACKOFF_MAX_SECONDS',
    });
  }
  if (config.LIVEKIT_ENABLED) {
    for (const key of ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const) {
      if (!config[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required when LIVEKIT_ENABLED=true`,
        });
      }
    }
  }
});

export type ServerConfig = z.infer<typeof serverConfigSchema>;

export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/** Formats issues as `ENV_VAR: message`. Values are never included. */
export function formatConfigIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`);
}

export function loadServerConfig(
  env: Record<string, string | undefined> = process.env,
): ServerConfig {
  const parsed = serverConfigSchema.safeParse(env);
  if (!parsed.success) throw new ConfigError(formatConfigIssues(parsed.error));
  return parsed.data;
}
