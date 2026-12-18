/**
 * Optional error-tracking webhook (Phase 10). When ERROR_TRACKING_WEBHOOK_URL is set,
 * unhandled 5xx errors are POSTed as small JSON documents. No vendor is bundled, and
 * only server-safe fields are sent: request id, method, route path (no query), message
 * and stack. Cookies, headers, bodies and member data are never included.
 */
export interface ErrorTrackerContext {
  requestId: string;
  method: string;
  path: string;
}

export interface ErrorTrackerOptions {
  url?: string;
  fetchImpl?: typeof fetch;
  log?: { warn: (obj: Record<string, unknown>, msg: string) => void };
  environment: string;
  version: string;
}

export interface ErrorTracker {
  enabled: boolean;
  capture(error: unknown, context: ErrorTrackerContext): void;
}

export function createErrorTracker(options: ErrorTrackerOptions): ErrorTracker {
  const url = options.url;
  const fetchImpl = options.fetchImpl ?? fetch;
  const log = options.log;

  return {
    enabled: Boolean(url),
    capture(error, context) {
      if (!url) return;
      const err = error instanceof Error ? error : new Error(String(error));
      const payload = {
        source: 'kismet-api',
        timestamp: new Date().toISOString(),
        environment: options.environment,
        version: options.version,
        requestId: context.requestId,
        method: context.method,
        path: context.path.split('?')[0],
        message: err.message.slice(0, 500),
        stack: err.stack?.slice(0, 4000) ?? null,
      };
      void (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        timer.unref?.();
        try {
          await fetchImpl(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
        } catch (sendError) {
          log?.warn(
            { err: sendError, requestId: context.requestId },
            'Error tracking webhook failed',
          );
        } finally {
          clearTimeout(timer);
        }
      })();
    },
  };
}
