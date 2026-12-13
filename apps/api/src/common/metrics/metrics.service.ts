import { Injectable } from '@nestjs/common';

interface RouteStats {
  count: number;
  durationSumSeconds: number;
}

/**
 * In-memory HTTP and email metrics (V2-13), rendered in Prometheus text
 * exposition format by `GET /api/health/metrics`.
 *
 * HTTP counters are per-process by design; `reminders_*` gauges are derived
 * from PostgreSQL at scrape time so they are correct across instances.
 * `emails_failed_total` counts send failures observed by this process's
 * MailService. Labels use the matched route pattern (never raw URLs), so
 * cardinality stays bounded by the route table.
 */
@Injectable()
export class MetricsService {
  private readonly httpRequests = new Map<string, RouteStats>();
  private emailFailures = 0;

  recordHttpRequest(method: string, route: string, status: number, durationMs: number): void {
    const key = `${method} ${route} ${status}`;
    const stats = this.httpRequests.get(key) ?? { count: 0, durationSumSeconds: 0 };
    stats.count += 1;
    stats.durationSumSeconds += durationMs / 1000;
    this.httpRequests.set(key, stats);
  }

  recordEmailFailure(): void {
    this.emailFailures += 1;
  }

  get emailFailuresTotal(): number {
    return this.emailFailures;
  }

  render(reminders: { dueLagSeconds: number; failed: number; outboundPending?: number; outboundFailed?: number }): string {
    const lines: string[] = [];

    lines.push('# HELP http_requests_total Total HTTP requests by method, route pattern and status.');
    lines.push('# TYPE http_requests_total counter');
    for (const [key, stats] of this.sortedEntries()) {
      const [method, route, status] = key.split(' ');
      lines.push(
        `http_requests_total{method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"} ${stats.count}`,
      );
    }

    lines.push('# HELP http_request_duration_seconds Total time spent handling HTTP requests.');
    lines.push('# TYPE http_request_duration_seconds summary');
    for (const [key, stats] of this.sortedEntries()) {
      const [method, route, status] = key.split(' ');
      const labels = `method="${escapeLabel(method)}",route="${escapeLabel(route)}",status="${escapeLabel(status)}"`;
      lines.push(`http_request_duration_seconds_sum{${labels}} ${stats.durationSumSeconds}`);
      lines.push(`http_request_duration_seconds_count{${labels}} ${stats.count}`);
    }

    lines.push('# HELP reminders_due_lag_seconds Age in seconds of the oldest due, undelivered reminder (0 when none are due).');
    lines.push('# TYPE reminders_due_lag_seconds gauge');
    lines.push(`reminders_due_lag_seconds ${reminders.dueLagSeconds}`);

    lines.push('# HELP reminders_failed_total Reminders currently in FAILED status in the database.');
    lines.push('# TYPE reminders_failed_total gauge');
    lines.push(`reminders_failed_total ${reminders.failed}`);

    lines.push('# HELP emails_failed_total Emails whose send failed in this process (MailService).');
    lines.push('# TYPE emails_failed_total counter');
    lines.push(`emails_failed_total ${this.emailFailures}`);

    lines.push('# HELP outbound_emails_pending Queued/processing outbox emails in the database (V2-16).');
    lines.push('# TYPE outbound_emails_pending gauge');
    lines.push(`outbound_emails_pending ${reminders.outboundPending ?? 0}`);

    lines.push('# HELP outbound_emails_failed Outbox emails exhausted retries in the database (V2-16).');
    lines.push('# TYPE outbound_emails_failed gauge');
    lines.push(`outbound_emails_failed ${reminders.outboundFailed ?? 0}`);

    lines.push('# HELP process_uptime_seconds Process uptime in seconds.');
    lines.push('# TYPE process_uptime_seconds gauge');
    lines.push(`process_uptime_seconds ${Math.round(process.uptime())}`);

    return `${lines.join('\n')}\n`;
  }

  private sortedEntries(): [string, RouteStats][] {
    return [...this.httpRequests.entries()].sort(([a], [b]) => a.localeCompare(b));
  }
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}
