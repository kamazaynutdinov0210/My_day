import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_PAGE_SIZE } from '../common/api-response';
import { PrismaService } from '../prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';
import { searchFilters } from '../common/search-filter';
import type { CreateProjectDto } from './dto/create-project.dto';
import type { ListProjectsQuery } from './dto/list-projects.query';
import type { UpdateProjectDto } from './dto/update-project.dto';

/** `progressPercent` is the shared Project field; `progress` stays for existing API callers. */
function progressOf(total: number, completed: number) {
  const ratio = total === 0 ? 0 : completed / total;
  return {
    progress: Math.round(ratio * 10000) / 100,
    progressPercent: Math.round(ratio * 100),
    taskStats: { total, completed },
  };
}

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService, private readonly activity: ActivityService) {}

  async list(
    userId: string,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
    filters: Pick<ListProjectsQuery, 'status' | 'priority' | 'search'> = {},
  ) {
    const skip = (page - 1) * pageSize;
    const search = filters.search?.trim();
    const where = {
      members: { some: { userId } },
      ...(filters.status?.length ? { status: { in: filters.status } } : {}),
      ...(filters.priority?.length ? { priority: { in: filters.priority } } : {}),
      ...(search ? { OR: searchFilters(['name', 'description'], search, this.prisma.isSqlite) } : {}),
    };
    const [projects, total] = await this.prisma.$transaction([
      this.prisma.project.findMany({ where, orderBy: { updatedAt: 'desc' }, skip, take: pageSize }),
      this.prisma.project.count({ where }),
    ]);
    // One aggregate query for every project instead of two count queries per
    // project (N+1 on larger workspaces).
    const ids = projects.map((project) => project.id);
    const tasks = ids.length
      ? await this.prisma.task.findMany({
          where: { projectId: { in: ids } },
          select: { projectId: true, status: true },
        })
      : [];
    const statsByProject = new Map<string, { total: number; completed: number }>();
    for (const task of tasks) {
      if (!task.projectId) continue;
      const stats = statsByProject.get(task.projectId) ?? { total: 0, completed: 0 };
      stats.total += 1;
      if (task.status === 'COMPLETED') stats.completed += 1;
      statsByProject.set(task.projectId, stats);
    }
    const items = projects.map((project) => {
      const stats = statsByProject.get(project.id) ?? { total: 0, completed: 0 };
      return { ...project, ...progressOf(stats.total, stats.completed) };
    });
    return { items, page, pageSize, total };
  }

  async get(userId: string, id: string) {
    const access = await this.accessibleProject(userId, id);
    return this.withProgress(access.id, access);
  }

  async create(userId: string, dto: CreateProjectDto) {
    const project = await this.prisma.project.create({
      data: {
        ownerId: userId,
        name: dto.name.trim(),
        description: dto.description,
        status: dto.status ?? 'PLANNING',
        priority: dto.priority ?? 'MEDIUM',
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        members: { create: { userId, role: 'OWNER' } },
      },
    });

    await this.activity.create({ userId, action: 'PROJECT_CREATED', entityType: 'PROJECT', entityId: project.id });
    return this.withProgress(project.id, project);
  }

  async update(userId: string, id: string, dto: UpdateProjectDto) {
    await this.accessibleProject(userId, id, 'EDITOR');
    const project = await this.prisma.project.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.deadline !== undefined ? { deadline: dto.deadline ? new Date(dto.deadline) : null } : {}),
      },
    });

    await this.activity.create({ userId, action: 'PROJECT_UPDATED', entityType: 'PROJECT', entityId: id });
    return this.withProgress(project.id, project);
  }

  async remove(userId: string, id: string) {
    await this.accessibleProject(userId, id, 'OWNER');
    await this.prisma.project.delete({ where: { id } });
    await this.activity.create({ userId, action: 'PROJECT_DELETED', entityType: 'PROJECT', entityId: id });
    return { deleted: true };
  }

  private async accessibleProject(
    userId: string,
    id: string,
    minRole: 'VIEWER' | 'EDITOR' | 'OWNER' = 'VIEWER',
  ) {
    const membership = await this.prisma.projectMember.findFirst({
      where: { projectId: id, userId },
      include: { project: true },
    });
    if (!membership) throw new NotFoundException('Project not found or access denied');
    const RANK: Record<string, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };
    if ((RANK[membership.role] ?? -1) < RANK[minRole]!) {
      throw new ForbiddenException('Insufficient project role');
    }
    return membership.project;
  }

  private async withProgress<T extends { id: string }>(projectId: string, project: T) {
    const [totalTasks, completedTasks] = await this.prisma.$transaction([
      this.prisma.task.count({ where: { projectId } }),
      this.prisma.task.count({ where: { projectId, status: 'COMPLETED' } }),
    ]);
    return { ...project, ...progressOf(totalTasks, completedTasks) };
  }
}
