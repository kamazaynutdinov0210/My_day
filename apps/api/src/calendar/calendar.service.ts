import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { OwnershipService } from '../common/ownership.service';
import type { CreateEventDto } from './dto/create-event.dto';
import type { ListEventsQuery } from './dto/list-events.query';
import type { UpdateEventDto } from './dto/update-event.dto';
import type { OverrideOccurrenceDto } from './dto/override-occurrence.dto';
import { expandOccurrences, isOccurrenceStart, isRecurring, remapOccurrenceStarts, type SeriesLike } from './recurrence';

@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly ownership: OwnershipService,
  ) {}

  /**
   * Occurrences overlapping [from, to). Recurring series are expanded in
   * their timezone (V2-08) and per-occurrence overrides applied (cancelled
   * ones omitted, moved ones relocated). Each row carries
   * `occurrenceStartAt` (the occurrence's original start; equals startAt for
   * single events) and `isOverride`. Plain array, not paginated.
   */
  async list(userId: string, query: Partial<ListEventsQuery> = {}) {
    const startAt = query.from ? new Date(query.from) : new Date(Date.now() - 7 * 86_400_000);
    const endAt = query.to ? new Date(query.to) : new Date(Date.now() + 30 * 86_400_000);

    const series = await this.prisma.calendarEvent.findMany({
      where: {
        userId,
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.category?.length ? { category: { in: query.category } } : {}),
        OR: [
          { recurrenceFreq: 'NONE', startAt: { lt: endAt }, endAt: { gt: startAt } },
          { recurrenceFreq: { not: 'NONE' }, startAt: { lt: endAt } },
        ],
      },
      orderBy: { startAt: 'asc' },
      include: { overrides: true },
    });

    const occurrences: Record<string, unknown>[] = [];
    for (const row of series) {
      const { overrides, ...event } = row;
      if (!isRecurring(row)) {
        occurrences.push({ ...event, occurrenceStartAt: row.startAt, isOverride: false });
        continue;
      }
      const byOccurrence = new Map(overrides.map((o) => [o.occurrenceStartAt.getTime(), o]));
      const forced = overrides.filter((o) => o.startAt).map((o) => o.occurrenceStartAt);
      for (const occ of expandOccurrences(row, startAt, endAt, forced)) {
        const override = byOccurrence.get(occ.startAt.getTime());
        if (override?.cancelled) continue;
        occurrences.push({
          ...event,
          title: override?.title ?? event.title,
          description: override?.description ?? event.description,
          location: override?.location ?? event.location,
          startAt: override?.startAt ?? occ.startAt,
          endAt: override?.endAt ?? occ.endAt,
          occurrenceStartAt: occ.startAt,
          isOverride: Boolean(override),
        });
      }
    }
    occurrences.sort(
      (a, b) => new Date(a.startAt as string).getTime() - new Date(b.startAt as string).getTime(),
    );
    return occurrences;
  }

  /** Create/update a per-occurrence exception (skip or move/rename one occurrence). */
  async setOccurrenceOverride(userId: string, id: string, occurrenceStartAt: string, dto: OverrideOccurrenceDto) {
    const series = await this.get(userId, id);
    if (!isRecurring(series)) {
      throw new BadRequestException('Event is not recurring; patch the event itself instead');
    }
    const occStart = new Date(occurrenceStartAt);
    if (Number.isNaN(occStart.getTime())) throw new BadRequestException('Invalid occurrenceStartAt');
    if (!isOccurrenceStart(series, occStart)) {
      throw new BadRequestException('Not an occurrence of this series');
    }
    if (Boolean(dto.startAt) !== Boolean(dto.endAt)) {
      throw new BadRequestException('startAt and endAt must be provided together');
    }
    const startAt = dto.startAt ? new Date(dto.startAt) : undefined;
    const endAt = dto.endAt ? new Date(dto.endAt) : undefined;
    if (startAt && endAt && endAt <= startAt) throw new BadRequestException('endAt must be after startAt');

    const data = {
      cancelled: dto.cancelled ?? false,
      title: dto.title?.trim(),
      description: dto.description,
      startAt,
      endAt,
      location: dto.location,
    };
    const override = await this.prisma.calendarEventOverride.upsert({
      where: { seriesId_occurrenceStartAt: { seriesId: id, occurrenceStartAt: occStart } },
      create: { seriesId: id, userId, occurrenceStartAt: occStart, ...data },
      update: data,
    });
    await this.activity.create({ userId, action: 'EVENT_UPDATED', entityType: 'EVENT', entityId: id });
    return override;
  }

  /** Remove an occurrence exception, restoring the series occurrence. */
  async removeOccurrenceOverride(userId: string, id: string, occurrenceStartAt: string) {
    await this.get(userId, id);
    const occStart = new Date(occurrenceStartAt);
    if (Number.isNaN(occStart.getTime())) throw new BadRequestException('Invalid occurrenceStartAt');
    const result = await this.prisma.calendarEventOverride.deleteMany({
      where: { seriesId: id, occurrenceStartAt: occStart },
    });
    if (result.count === 0) throw new NotFoundException('Occurrence override not found');
    await this.activity.create({ userId, action: 'EVENT_UPDATED', entityType: 'EVENT', entityId: id });
    return { deleted: true };
  }

  async get(userId: string, id: string) {
    const event = await this.prisma.calendarEvent.findFirst({ where: { id, userId } });
    if (!event) throw new NotFoundException('Calendar event not found');
    return event;
  }

  async create(userId: string, dto: CreateEventDto) {
    const startAt = new Date(dto.startAt);
    const endAt = new Date(dto.endAt);
    if (endAt <= startAt) throw new BadRequestException('endAt must be after startAt');

    if (dto.projectId) await this.ownership.assertProjectMembership(userId, dto.projectId);

    // Default to user's timezone if not provided
    let timezone = dto.timezone;
    if (!timezone) {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { timezone: true } });
      timezone = user?.timezone ?? 'Asia/Tashkent';
    }

    const event = await this.prisma.calendarEvent.create({
      data: {
        userId,
        title: dto.title.trim(),
        description: dto.description,
        startAt,
        endAt,
        timezone,
        location: dto.location,
        category: dto.category,
        priority: dto.priority,
        status: dto.status,
        recurrenceFreq: dto.recurrenceFreq,
        recurrenceRule: dto.recurrenceRule,
        projectId: dto.projectId,
      },
    });
    await this.activity.create({ userId, action: 'EVENT_CREATED', entityType: 'EVENT', entityId: event.id });
    return event;
  }

  async update(userId: string, id: string, dto: UpdateEventDto) {
    const current = await this.get(userId, id);
    const startAt = dto.startAt !== undefined ? new Date(dto.startAt) : current.startAt;
    const endAt = dto.endAt !== undefined ? new Date(dto.endAt) : current.endAt;
    if (endAt <= startAt) throw new BadRequestException('endAt must be after startAt');

    if (dto.projectId) await this.ownership.assertProjectMembership(userId, dto.projectId);

    const next: SeriesLike = {
      startAt,
      endAt,
      timezone: dto.timezone ?? current.timezone,
      recurrenceFreq: dto.recurrenceFreq ?? current.recurrenceFreq,
      recurrenceRule: dto.recurrenceRule !== undefined ? dto.recurrenceRule : current.recurrenceRule,
    };
    const overrideMoves = await this.overrideMoves(id, current, next);
    const updateEvent = this.prisma.calendarEvent.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.startAt !== undefined ? { startAt } : {}),
        ...(dto.endAt !== undefined ? { endAt } : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
        ...(dto.location !== undefined ? { location: dto.location } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.recurrenceFreq !== undefined ? { recurrenceFreq: dto.recurrenceFreq } : {}),
        ...(dto.recurrenceRule !== undefined ? { recurrenceRule: dto.recurrenceRule } : {}),
        ...(dto.projectId !== undefined ? { projectId: dto.projectId } : {}),
      },
    });
    const [event] = await this.prisma.$transaction([updateEvent, ...overrideMoves]);
    await this.activity.create({
      userId,
      action: startAt.getTime() !== current.startAt.getTime() || endAt.getTime() !== current.endAt.getTime() ? 'EVENT_MOVED' : 'EVENT_UPDATED',
      entityType: 'EVENT',
      entityId: id,
    });
    return event;
  }

  /** Writes that keep skipped and moved occurrences attached when the series time changes. */
  private async overrideMoves(id: string, before: SeriesLike, after: SeriesLike) {
    const timeChanged = before.startAt.getTime() !== after.startAt.getTime() || before.timezone !== after.timezone;
    if (!timeChanged || !isRecurring(before) || !isRecurring(after)) return [];
    const overrides = await this.prisma.calendarEventOverride.findMany({ where: { seriesId: id } });
    const starts = remapOccurrenceStarts(before, after, overrides.map((o) => o.occurrenceStartAt));
    const moved = overrides
      .map((override, i) => ({ override, occurrenceStartAt: starts[i]! }))
      .filter(({ override, occurrenceStartAt }) => occurrenceStartAt.getTime() !== override.occurrenceStartAt.getTime());
    if (moved.length === 0) return [];
    // Delete and re-create: updating one by one can collide on (seriesId, occurrenceStartAt).
    return [
      this.prisma.calendarEventOverride.deleteMany({ where: { id: { in: moved.map((m) => m.override.id) } } }),
      this.prisma.calendarEventOverride.createMany({
        data: moved.map((m) => ({ ...m.override, occurrenceStartAt: m.occurrenceStartAt })),
      }),
    ];
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.calendarEvent.delete({ where: { id } });
    await this.activity.create({ userId, action: 'EVENT_DELETED', entityType: 'EVENT', entityId: id });
    return { deleted: true };
  }
}
