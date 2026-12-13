import { Global, Module } from '@nestjs/common';
import { OwnershipService } from './ownership.service';
import { MetricsService } from './metrics/metrics.service';

@Global()
@Module({ providers: [OwnershipService, MetricsService], exports: [OwnershipService, MetricsService] })
export class CommonModule {}