import { API_PREFIX, type SuccessEnvelope } from '@kismet/shared';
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
