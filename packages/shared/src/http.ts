import type { ErrorCode, ErrorDetail, ErrorEnvelope } from './errors.js';

/**
 * Success envelope contract: every 2xx API response wraps its payload in `data`.
 */
export interface SuccessEnvelope<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export function successEnvelope<T>(data: T, meta?: Record<string, unknown>): SuccessEnvelope<T> {
  return meta === undefined ? { data } : { data, meta };
}

export interface ErrorEnvelopeInput {
  code: string;
  message: string;
  details?: ErrorDetail[] | Record<string, unknown>;
  requestId?: string;
}

export function errorEnvelope(input: ErrorEnvelopeInput): ErrorEnvelope {
  const error: ErrorEnvelope['error'] = { code: input.code, message: input.message };
  if (input.details !== undefined) error.details = input.details;
  if (input.requestId !== undefined) error.requestId = input.requestId;
  return { error };
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export const API_PREFIX = '/api/v1' as const;

export const HEALTH_PATHS = {
  liveness: '/healthz',
  readiness: '/readyz',
  api: `${API_PREFIX}/health`,
} as const;

export type HealthStatus = 'ok' | 'degraded' | 'unavailable';

export interface HealthCheckResult {
  status: 'ok' | 'fail' | 'skipped';
  latencyMs?: number;
  message?: string;
}

export interface HealthReport {
  status: HealthStatus;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  checks?: Record<string, HealthCheckResult>;
}

export type KnownErrorCode = ErrorCode;
