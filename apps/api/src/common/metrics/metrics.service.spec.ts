import { afterEach, describe, expect, it, vi } from 'vitest';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders Prometheus counters keyed by method, route pattern and status', () => {
    const metrics = new MetricsService();
    metrics.recordHttpRequest('GET', '/api/tasks/:id', 200, 12);
    metrics.recordHttpRequest('GET', '/api/tasks/:id', 200, 8);
    metrics.recordHttpRequest('POST', '/api/auth/login', 401, 250);

    const output = metrics.render({ dueLagSeconds: 42, failed: 2 });

    expect(output).toContain('# TYPE http_requests_total counter');
    expect(output).toContain(
      'http_requests_total{method="GET",route="/api/tasks/:id",status="200"} 2',
    );
    expect(output).toContain(
      'http_requests_total{method="POST",route="/api/auth/login",status="401"} 1',
    );
    expect(output).toContain(
      'http_request_duration_seconds_count{method="GET",route="/api/tasks/:id",status="200"} 2',
    );
    expect(output).toContain('reminders_due_lag_seconds 42');
    expect(output).toContain('reminders_failed_total 2');
    expect(output).toContain('emails_failed_total 0');
  });

  it('counts email failures', () => {
    const metrics = new MetricsService();
    metrics.recordEmailFailure();
    metrics.recordEmailFailure();
    expect(metrics.render({ dueLagSeconds: 0, failed: 0 })).toContain('emails_failed_total 2');
  });

  it('escapes label values', () => {
    const metrics = new MetricsService();
    metrics.recordHttpRequest('GET', '/weird"route\\x', 200, 1);
    const output = metrics.render({ dueLagSeconds: 0, failed: 0 });
    expect(output).toContain('route="/weird\\"route\\\\x"');
  });
});
