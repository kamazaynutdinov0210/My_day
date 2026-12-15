import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { PushSubscribeDto } from './dto/push-subscribe.dto';
import { isAllowedPushEndpoint } from './push-endpoint';

/**
 * Web Push subscriptions (V2-06). Sending happens in the reminders worker;
 * the API only stores subscriptions and exposes the VAPID public key.
 * Every subscription is scoped to the session user — an endpoint already
 * owned by a different account is rejected instead of being reassigned.
 */
@Controller('push')
@UseGuards(SessionAuthGuard)
export class PushController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('vapid-public-key')
  vapidPublicKey() {
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    if (!publicKey) {
      throw new ServiceUnavailableException('Web Push is not configured on this deployment');
    }
    return { success: true, data: { publicKey } };
  }

  @Get('subscriptions')
  async listSubscriptions(@CurrentUser() user: AuthenticatedRequest['user']) {
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, endpoint: true, userAgent: true, createdAt: true },
    });
    return { success: true, data: subscriptions };
  }

  @Post('subscriptions')
  @UseGuards(CsrfGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async subscribe(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Body() dto: PushSubscribeDto,
  ) {
    // Defense in depth: the DTO already enforces this via ValidationPipe,
    // but never store an endpoint the worker must not call (SSRF guard).
    if (!isAllowedPushEndpoint(dto.endpoint)) {
      throw new BadRequestException('Invalid push endpoint');
    }
    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint: dto.endpoint },
      select: { id: true, userId: true },
    });
    if (existing && existing.userId !== user.id) {
      throw new ConflictException('This push subscription belongs to a different account');
    }

    const subscription = existing
      ? await this.prisma.pushSubscription.update({
          where: { id: existing.id },
          data: { p256dh: dto.keys.p256dh, auth: dto.keys.auth },
          select: { id: true, endpoint: true, createdAt: true },
        })
      : await this.prisma.pushSubscription.create({
          data: {
            userId: user.id,
            endpoint: dto.endpoint,
            p256dh: dto.keys.p256dh,
            auth: dto.keys.auth,
          },
          select: { id: true, endpoint: true, createdAt: true },
        });
    return { success: true, data: subscription };
  }

  @Delete('subscriptions/:id')
  @UseGuards(CsrfGuard)
  async unsubscribe(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Param('id') id: string,
  ) {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: { id, userId: user.id },
    });
    if (result.count === 0) throw new NotFoundException('Push subscription not found');
    return { success: true, data: null };
  }
}
