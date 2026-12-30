import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MetricsService } from '../common/metrics/metrics.service';
import type { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';

function makeController() {
  const prisma = {
    $queryRaw: vi.fn(async () => [{ lag: 7, failed: 3 }]),
  } as unknown as PrismaService;
  const metrics = new MetricsService();
  metrics.recordHttpRequest('GET', '/api/health', 200, 5);
  return { controller: new HealthController(prisma, metrics), prisma };
}

describe('HealthController metrics endpoint', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is disabled (503) when METRICS_TOKEN is not configured', async () => {
    vi.stubEnv('METRICS_TOKEN', '');
    const { controller } = makeController();
    await expect(controller.metricsEndpoint('Bearer anything')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('rejects a wrong token', async () => {
    vi.stubEnv('METRICS_TOKEN', 'correct-horse-token');
    const { controller } = makeController();
    await expect(controller.metricsEndpoint('Bearer wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(controller.metricsEndpoint(undefined, 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('renders metrics for a valid Bearer or header token', async () => {
    vi.stubEnv('METRICS_TOKEN', 'correct-horse-token');
    const { controller } = makeController();

    const viaBearer = await controller.metricsEndpoint('Bearer correct-horse-token');
    expect(viaBearer).toContain('http_requests_total');
    expect(viaBearer).toContain('reminders_due_lag_seconds 7');

    const viaHeader = await controller.metricsEndpoint(undefined, 'correct-horse-token');
    expect(viaHeader).toContain('reminders_failed_total 3');
  });
});
