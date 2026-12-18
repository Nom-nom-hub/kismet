import { API_PREFIX, type ErrorEnvelope, type SuccessEnvelope } from '@kismet/shared';
import { apiUrl, loadClientConfig, type ClientConfig } from '@kismet/config/client';

export const clientConfig: ClientConfig = loadClientConfig(import.meta.env);

export interface ApiHealth {
  status: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
}

/** Error thrown for any non-2xx API response. Carries the shared error envelope fields. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** Reads a non-HttpOnly cookie (used for the double-submit CSRF token). */
export function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const row = document.cookie.split('; ').find((entry) => entry.startsWith(prefix));
  if (!row) return null;
  try {
    return decodeURIComponent(row.slice(prefix.length));
  } catch {
    return row.slice(prefix.length);
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

/**
 * Calls the Kismet API with the session cookie and the CSRF header.
 * Returns the unwrapped `data` payload or throws an ApiError.
 */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  let body: BodyInit | undefined;

  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (method !== 'GET') {
    const csrf = readCookie('kismet_csrf');
    if (csrf) headers['x-csrf-token'] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(clientConfig, path), {
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the Kismet API. Check your connection.');
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = (payload as Partial<ErrorEnvelope> | null)?.error;
    throw new ApiError(
      response.status,
      envelope?.code ?? 'REQUEST_FAILED',
      envelope?.message ?? `Request failed with HTTP ${response.status}`,
      envelope?.details,
    );
  }

  return (payload as SuccessEnvelope<T>).data;
}

/** Resolves an API-relative asset path (for example an avatar URL) against the API base. */
export function assetUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//.test(path)) return path;
  return apiUrl(clientConfig, path);
}

/** First field error message from a VALIDATION_ERROR envelope, if present. */
export function fieldErrors(error: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!isApiError(error) || !Array.isArray(error.details)) return result;
  for (const detail of error.details as Array<{ path?: string; message?: string }>) {
    if (detail.path && detail.message && !result[detail.path]) result[detail.path] = detail.message;
  }
  return result;
}

/** Calls the real API health endpoint. Throws on network or protocol errors. */
export async function fetchApiHealth(
  config: ClientConfig,
  signal?: AbortSignal,
): Promise<ApiHealth> {
  const response = await fetch(apiUrl(config, `${API_PREFIX}/health`), {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`API responded with HTTP ${response.status}`);
  const body = (await response.json()) as Partial<SuccessEnvelope<ApiHealth>>;
  if (!body.data || typeof body.data.status !== 'string') {
    throw new Error('Unexpected response from the API health endpoint');
  }
  return body.data;
}
