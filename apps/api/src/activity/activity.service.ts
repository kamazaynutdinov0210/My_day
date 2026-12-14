import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { ActivityAction, EntityType } from '../common/enums';
import { encodeJsonValue } from '../common/sqlite-compat';

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  create(input: {
    userId: string;
    action: ActivityAction;
    entityType: EntityType;
    entityId: string;
    metadata?: Prisma.InputJsonObject;
  }) {
    return this.prisma.activityLog.create({
      data: {
        userId: input.userId,
        action: input.action as never,
        entityType: input.entityType as never,
        entityId: input.entityId,
        metadata: encodeJsonValue(input.metadata, this.prisma.isSqlite) as never,
      },
    });
  }
}
