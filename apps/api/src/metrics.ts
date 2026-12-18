/**
 * Small dependency-free Prometheus text metrics registry (Phase 10).
 * Records HTTP request counts and latency histograms and renders them in the
 * Prometheus exposition format. Route labels use the registered route pattern,
 * never the raw URL, so labelled cardinality stays bounded.
 */
export const HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10] as const;

interface HttpEntry {
  count: number;
  sumSeconds: number;
  buckets: number[];
}

export interface MetricsSnapshot {
  wsConnections: number;
  matchmakingQueueDepth: number;
  activeRooms: number;
  errors5xx: number;
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(6);
}

export interface MetricsRegistry {
  observeHttp(method: string, route: string, statusCode: number, durationMs: number): void;
  incError5xx(): void;
  render(snapshot: MetricsSnapshot): string;
}

export function createMetricsRegistry(): MetricsRegistry {
  const http = new Map<string, HttpEntry>();
  let errors5xx = 0;
  const startedAt = Date.now();

  return {
    observeHttp(method, route, statusCode, durationMs) {
      const key = `${method}\u0000${route}\u0000${statusCode}`;
      const seconds = Math.max(0, durationMs) / 1000;
      let entry = http.get(key);
      if (!entry) {
        entry = { count: 0, sumSeconds: 0, buckets: new Array(HTTP_BUCKETS.length).fill(0) };
        http.set(key, entry);
      }
      entry.count += 1;
      entry.sumSeconds += seconds;
      for (let i = 0; i < HTTP_BUCKETS.length; i += 1) {
        if (seconds <= (HTTP_BUCKETS[i] ?? Infinity))
          entry.buckets[i] = (entry.buckets[i] ?? 0) + 1;
      }
      if (statusCode >= 500) errors5xx += 1;
    },

    incError5xx() {
      errors5xx += 1;
    },

    render(snapshot) {
      const lines: string[] = [];
      lines.push(
        '# HELP kismet_http_requests_total Total HTTP requests by method, route and status.',
      );
      lines.push('# TYPE kismet_http_requests_total counter');
      const groups = new Map<string, Map<string, HttpEntry & { method: string; route: string }>>();
      for (const [key, entry] of http.entries()) {
        const [method = '', route = '', status = '0'] = key.split('\u0000');
        const base = `${method}\u0000${route}`;
        const group = groups.get(base) ?? new Map();
        group.set(status, { ...entry, method, route });
        groups.set(base, group);
        lines.push(
          `kismet_http_requests_total{method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"} ${entry.count}`,
        );
      }

      lines.push('# HELP kismet_http_request_duration_seconds HTTP request duration histogram.');
      lines.push('# TYPE kismet_http_request_duration_seconds histogram');
      for (const [base, group] of groups.entries()) {
        const [method = '', route = ''] = base.split('\u0000');
        const totals = { count: 0, sum: 0, buckets: new Array(HTTP_BUCKETS.length).fill(0) };
        for (const entry of group.values()) {
          totals.count += entry.count;
          totals.sum += entry.sumSeconds;
          entry.buckets.forEach((value, index) => {
            totals.buckets[index] = (totals.buckets[index] ?? 0) + value;
          });
        }
        const labels = `method="${escapeLabel(method)}",route="${escapeLabel(route)}"`;
        HTTP_BUCKETS.forEach((bucket, index) => {
          lines.push(
            `kismet_http_request_duration_seconds_bucket{${labels},le="${bucket}"} ${totals.buckets[index] ?? 0}`,
          );
        });
        lines.push(
          `kismet_http_request_duration_seconds_bucket{${labels},le="+Inf"} ${totals.count}`,
        );
        lines.push(
          `kismet_http_request_duration_seconds_sum{${labels}} ${formatNumber(totals.sum)}`,
        );
        lines.push(`kismet_http_request_duration_seconds_count{${labels}} ${totals.count}`);
      }

      lines.push('# HELP kismet_http_errors_5xx_total Total 5xx HTTP responses.');
      lines.push('# TYPE kismet_http_errors_5xx_total counter');
      lines.push(`kismet_http_errors_5xx_total ${errors5xx}`);

      lines.push('# HELP kismet_ws_connections Current authenticated Socket.IO connections.');
      lines.push('# TYPE kismet_ws_connections gauge');
      lines.push(`kismet_ws_connections ${snapshot.wsConnections}`);

      lines.push('# HELP kismet_matchmaking_queue_depth Members waiting in the matchmaking queue.');
      lines.push('# TYPE kismet_matchmaking_queue_depth gauge');
      lines.push(`kismet_matchmaking_queue_depth ${snapshot.matchmakingQueueDepth}`);

      lines.push('# HELP kismet_rooms_active Current live rooms.');
      lines.push('# TYPE kismet_rooms_active gauge');
      lines.push(`kismet_rooms_active ${snapshot.activeRooms}`);

      lines.push('# HELP kismet_process_uptime_seconds Process uptime in seconds.');
      lines.push('# TYPE kismet_process_uptime_seconds gauge');
      lines.push(`kismet_process_uptime_seconds ${Math.floor((Date.now() - startedAt) / 1000)}`);

      return `${lines.join('\n')}\n`;
    },
  };
}
