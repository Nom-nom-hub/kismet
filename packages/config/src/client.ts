import { z } from 'zod';

/**
 * Browser configuration for the Vite apps (web and admin). Only VITE_* values are
 * exposed to client bundles, so nothing secret belongs here.
 */
const DEFAULT_API_URL = 'http://localhost:4000';
const DEFAULT_WS_URL = '/socket.io';

const apiUrlSchema = z
  .string()
  .optional()
  .transform((value) => (value === undefined ? DEFAULT_API_URL : value.trim()))
  .refine(
    (value) => value === '' || value.startsWith('/') || /^https?:\/\//.test(value),
    'VITE_API_URL must be empty, an http(s) URL or an absolute path',
  )
  .transform((value) => (value.length > 1 ? value.replace(/\/+$/, '') : value));

const wsUrlSchema = z
  .string()
  .optional()
  .transform((value) =>
    value === undefined || value.trim() === '' ? DEFAULT_WS_URL : value.trim(),
  )
  .refine(
    (value) => value.startsWith('/') || /^wss?:\/\//.test(value),
    'VITE_WS_URL must be a ws(s) URL or an absolute path',
  );

const clientConfigSchema = z.object({
  VITE_API_URL: apiUrlSchema,
  VITE_WS_URL: wsUrlSchema,
  VITE_APP_VERSION: z.string().min(1).max(64).default('0.1.0'),
});

export type ClientConfig = z.infer<typeof clientConfigSchema>;

export class ClientConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientConfigError';
  }
}

export function loadClientConfig(env: Record<string, unknown>): ClientConfig {
  const parsed = clientConfigSchema.safeParse(env);
  if (!parsed.success) {
    throw new ClientConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
    );
  }
  return parsed.data;
}

/**
 * Resolves an API path against the configured base.
 * Empty base means same origin, e.g. apiUrl(cfg, '/api/v1/health') -> '/api/v1/health'.
 */
export function apiUrl(config: ClientConfig, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${config.VITE_API_URL}${normalizedPath}`;
}
