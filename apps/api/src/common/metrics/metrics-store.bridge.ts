import { MetricsService } from './metrics.service';

/**
 * Rust-port bridge shim (rust/DECISIONS.md ADR-022). rust-anything cannot bridge a class
 * with an accessor, so this methods-only class delegates every call to MetricsService
 * unchanged. `render` takes the uptime as an argument and pins `process.uptime()` to it for
 * the delegated call, so recorded output does not depend on the recording process.
 * Not imported by the app; delete it with the bridge at cut-over.
 */
export class MetricsStore {
  private readonly inner = new MetricsService();

  recordHttpRequest(method: string, route: string, status: number, durationMs: number): void {
    this.inner.recordHttpRequest(method, route, status, durationMs);
  }

  recordEmailFailure(): void {
    this.inner.recordEmailFailure();
  }

  emailFailuresTotal(): number {
    return this.inner.emailFailuresTotal;
  }

  render(
    reminders: {
      dueLagSeconds: number;
      failed: number;
      outboundPending?: number;
      outboundFailed?: number;
    },
    uptimeSeconds: number,
  ): string {
    const realUptime = process.uptime;
    process.uptime = () => uptimeSeconds;
    try {
      return this.inner.render(reminders);
    } finally {
      process.uptime = realUptime;
    }
  }
}
