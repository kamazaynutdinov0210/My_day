import { Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_PAGE_SIZE } from '../common/api-response';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { OwnershipService } from '../common/ownership.service';
import { searchFilters } from '../common/search-filter';
import type { CreateNoteDto } from './dto/create-note.dto';
import type { UpdateNoteDto } from './dto/update-note.dto';

const WITH_TAGS = { tags: { select: { tagId: true } } } as const;

/** Flattens the NoteTag join rows into the `tagIds` shape the shared Note type exposes. */
function withTagIds<T extends { tags?: { tagId: string }[] }>(note: T) {
  const { tags, ...rest } = note;
  return { ...rest, tagIds: (tags ?? []).map((tag) => tag.tagId) };
}

@Injectable()
export class NotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly ownership: OwnershipService,
  ) {}

  async list(userId: string, search?: string, tagIds?: string[], page = 1, pageSize = DEFAULT_PAGE_SIZE) {
    const skip = (page - 1) * pageSize;
    const where = {
      userId,
      ...(tagIds?.length ? { tags: { some: { tagId: { in: tagIds } } } } : {}),
      ...(search ? { OR: searchFilters(['title', 'content'], search, this.prisma.isSqlite) } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.note.findMany({ where, include: WITH_TAGS, orderBy: { updatedAt: 'desc' }, skip, take: pageSize }),
      this.prisma.note.count({ where }),
    ]);
    return { items: items.map(withTagIds), page, pageSize, total };
  }

  async get(userId: string, id: string) {
    const note = await this.prisma.note.findFirst({ where: { id, userId }, include: WITH_TAGS });
    if (!note) throw new NotFoundException('Note not found');
    return withTagIds(note);
  }

  async create(userId: string, dto: CreateNoteDto) {
    if (dto.projectId) await this.ownership.assertProjectMembership(userId, dto.projectId);
    if (dto.taskId) await this.ownership.assertOwnedTask(userId, dto.taskId);
    if (dto.eventId) await this.ownership.assertOwnedEvent(userId, dto.eventId);
    if (dto.tagIds?.length) await this.ownership.assertOwnedTags(userId, dto.tagIds);

    const creating = this.prisma.note.create({
      data: {
        id: dto.id,
        userId,
        title: dto.title.trim(),
        content: dto.content,
        type: dto.type,
        projectId: dto.projectId,
        taskId: dto.taskId,
        eventId: dto.eventId,
        ...(dto.tagIds?.length ? { tags: { create: dto.tagIds.map((tagId) => ({ tagId })) } } : {}),
      },
      include: WITH_TAGS,
    });
    let note: Awaited<typeof creating>;
    try {
      note = await creating;
    } catch (err) {
      // P2002: the note is already here, the client just never got the answer. This request says how all of it is now.
      if (!dto.id || (err as { code?: string }).code !== 'P2002') throw err;
      const { id, projectId = null, taskId = null, eventId = null, tagIds = [], ...rest } = dto;
      return this.update(userId, id, { ...rest, projectId, taskId, eventId, tagIds } as UpdateNoteDto);
    }
    await this.activity.create({ userId, action: 'NOTE_CREATED', entityType: 'NOTE', entityId: note.id });
    return withTagIds(note);
  }

  async update(userId: string, id: string, dto: UpdateNoteDto) {
    await this.get(userId, id);
    if (dto.projectId) await this.ownership.assertProjectMembership(userId, dto.projectId);
    if (dto.taskId) await this.ownership.assertOwnedTask(userId, dto.taskId);
    if (dto.eventId) await this.ownership.assertOwnedEvent(userId, dto.eventId);
    if (dto.tagIds?.length) await this.ownership.assertOwnedTags(userId, dto.tagIds);

    const note = await this.prisma.note.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.content !== undefined ? { content: dto.content } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.projectId !== undefined ? { projectId: dto.projectId } : {}),
        ...(dto.taskId !== undefined ? { taskId: dto.taskId } : {}),
        ...(dto.eventId !== undefined ? { eventId: dto.eventId } : {}),
        ...(dto.tagIds !== undefined
          ? { tags: { deleteMany: {}, create: dto.tagIds.map((tagId) => ({ tagId })) } }
          : {}),
      },
      include: WITH_TAGS,
    });
    await this.activity.create({ userId, action: 'NOTE_UPDATED', entityType: 'NOTE', entityId: id });
    return withTagIds(note);
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.note.delete({ where: { id } });
    await this.activity.create({ userId, action: 'NOTE_DELETED', entityType: 'NOTE', entityId: id });
    return { deleted: true };
  }
}
