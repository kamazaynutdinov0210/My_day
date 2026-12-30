import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ProjectsService } from './projects.service';

type Role = 'VIEWER' | 'EDITOR' | 'OWNER';

function makeService(role: Role | null) {
  const project = { id: 'project-1', name: 'Demo' };
  const prisma = {
    projectMember: {
      findFirst: vi.fn().mockResolvedValue(
        role ? { role, project } : null,
      ),
    },
    project: {
      update: vi.fn().mockResolvedValue({ id: 'project-1', name: 'Renamed' }),
      delete: vi.fn().mockResolvedValue({ id: 'project-1' }),
    },
    task: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const activity = { create: vi.fn().mockResolvedValue(undefined) };
  const service = new ProjectsService(prisma as never, activity as never);
  return { service, prisma, activity };
}

describe('ProjectsService', () => {
  it('calculates project progress from actual task counts', async () => {
    const prisma = {
      project: { findFirst: vi.fn() },
      task: {
        count: vi.fn()
          .mockResolvedValueOnce(8)
          .mockResolvedValueOnce(3),
      },
      $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    const service = new ProjectsService(prisma as never, { create: vi.fn() } as never);

    const withProgress = (service as unknown as {
      withProgress: (id: string, project: { id: string; name: string }) => Promise<{ progress: number; taskStats: unknown }>;
    }).withProgress.bind(service);
    const result = await withProgress('project-1', { id: 'project-1', name: 'Demo' });
    expect(result.progress).toBe(37.5);
    expect(result.taskStats).toEqual({ total: 8, completed: 3 });
  });

  it('list filters by status and returns the shared progressPercent field', async () => {
    const prisma = {
      isSqlite: false,
      project: {
        findMany: vi.fn().mockResolvedValue([{ id: 'p1', name: 'Demo' }]),
        count: vi.fn().mockResolvedValue(1),
      },
      task: {
        findMany: vi.fn().mockResolvedValue([
          { projectId: 'p1', status: 'COMPLETED' },
          { projectId: 'p1', status: 'TODO' },
          { projectId: 'p1', status: 'TODO' },
        ]),
      },
      $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };
    const service = new ProjectsService(prisma as never, { create: vi.fn() } as never);
    const { items } = await service.list('user-1', 1, 20, { status: ['ACTIVE'] });
    const where = expect.objectContaining({ members: { some: { userId: 'user-1' } }, status: { in: ['ACTIVE'] } });
    expect(prisma.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(prisma.project.count).toHaveBeenCalledWith({ where });
    expect(items[0]).toMatchObject({ progress: 33.33, progressPercent: 33 });
  });

  it('rejects a non-member with NotFound (no existence leak)', async () => {
    const { service } = makeService(null);
    await expect(service.get('outsider', 'project-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('outsider', 'project-1', { name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('outsider', 'project-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('VIEWER can read but cannot update or delete', async () => {
    const { service, prisma } = makeService('VIEWER');
    await expect(service.get('viewer-1', 'project-1')).resolves.toMatchObject({ id: 'project-1' });
    await expect(service.update('viewer-1', 'project-1', { name: 'X' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('viewer-1', 'project-1')).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.project.update).not.toHaveBeenCalled();
    expect(prisma.project.delete).not.toHaveBeenCalled();
  });

  it('EDITOR can update but cannot delete', async () => {
    const { service, prisma } = makeService('EDITOR');
    await expect(service.update('editor-1', 'project-1', { name: 'Renamed' })).resolves.toMatchObject({ name: 'Renamed' });
    expect(prisma.project.update).toHaveBeenCalledOnce();
    await expect(service.remove('editor-1', 'project-1')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove('editor-1', 'project-1')).rejects.toThrow('Insufficient project role');
    expect(prisma.project.delete).not.toHaveBeenCalled();
  });

  it('OWNER can update and delete', async () => {
    const { service, prisma } = makeService('OWNER');
    await expect(service.update('owner-1', 'project-1', { name: 'Renamed' })).resolves.toMatchObject({ name: 'Renamed' });
    await expect(service.remove('owner-1', 'project-1')).resolves.toEqual({ deleted: true });
    expect(prisma.project.update).toHaveBeenCalledOnce();
    expect(prisma.project.delete).toHaveBeenCalledOnce();
  });
});
