import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotesService } from './notes.service';

function buildService() {
  const prisma = {
    note: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'note-1',
        userId: 'user-1',
        title: data.title,
        content: data.content ?? null,
        // Mimic the NoteTag join rows the nested `create` would produce.
        tags: ((data.tags as { create?: { tagId: string }[] })?.create ?? []).map((t) => ({
          tagId: t.tagId,
        })),
      })),
      update: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(async (_args?: { where?: Record<string, unknown> }) => [] as unknown[]),
      count: vi.fn(async () => 0),
    },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const activity = { create: vi.fn() };
  const ownership = {
    assertOwnedTags: vi.fn(),
    assertOwnedTask: vi.fn(),
    assertOwnedEvent: vi.fn(),
    assertProjectMembership: vi.fn(),
  };
  const service = new NotesService(prisma as never, activity as never, ownership as never);
  return { service, prisma, ownership };
}

describe('NotesService tags', () => {
  beforeEach(() => vi.clearAllMocks());

  it('stores tagIds as NoteTag rows and returns them flattened', async () => {
    const { service, prisma, ownership } = buildService();

    const note = await service.create('user-1', {
      title: '  Standup notes ',
      content: 'discussed tags',
      tagIds: ['tag-1', 'tag-2'],
    } as never);

    expect(ownership.assertOwnedTags).toHaveBeenCalledWith('user-1', ['tag-1', 'tag-2']);
    expect(prisma.note.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          title: 'Standup notes',
          tags: { create: [{ tagId: 'tag-1' }, { tagId: 'tag-2' }] },
        }),
      }),
    );
    expect(note).toMatchObject({ id: 'note-1', tagIds: ['tag-1', 'tag-2'] });
    expect(note).not.toHaveProperty('tags');
  });

  it('does not let a note reference a tag the user does not own', async () => {
    const { service, prisma, ownership } = buildService();
    ownership.assertOwnedTags.mockRejectedValueOnce(new BadRequestException('Tag not found'));

    await expect(
      service.create('user-1', { title: 'Note', tagIds: ['someone-elses-tag'] } as never),
    ).rejects.toThrow('Tag not found');
    expect(prisma.note.create).not.toHaveBeenCalled();
  });

  it('filters the list by tagIds', async () => {
    const { service, prisma } = buildService();

    await service.list('user-1', undefined, ['tag-1']);

    expect(prisma.note.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          tags: { some: { tagId: { in: ['tag-1'] } } },
        }),
      }),
    );
  });

  it('omits the tag filter when no tagIds are given', async () => {
    const { service, prisma } = buildService();

    await service.list('user-1');

    const where = prisma.note.findMany.mock.calls[0]?.[0]?.where ?? {};
    expect(where).not.toHaveProperty('tags');
  });
});

describe('NotesService create with an id from the client', () => {
  const ID = 'cabcdefghijklmnopqrstuvwx';
  const taken = Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

  it('stores the note under that id', async () => {
    const { service, prisma } = buildService();

    await service.create('user-1', { id: ID, title: 'Note', content: 'a' });

    expect(prisma.note.create.mock.calls[0]?.[0].data).toMatchObject({ id: ID, userId: 'user-1' });
  });

  it('sent a second time, brings the same note up to date', async () => {
    const { service, prisma } = buildService();
    prisma.note.create.mockRejectedValueOnce(taken);
    prisma.note.findFirst.mockResolvedValueOnce({ id: ID, userId: 'user-1', tags: [] });
    prisma.note.update.mockResolvedValueOnce({ id: ID, title: 'Note', content: 'last words', tags: [] });

    const note = await service.create('user-1', { id: ID, title: 'Note', content: 'last words' });

    expect(prisma.note.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ID },
        // What the second request leaves out is no longer on the note.
        data: expect.objectContaining({ content: 'last words', projectId: null, taskId: null, tags: { deleteMany: {}, create: [] } }),
      }),
    );
    expect(note).toMatchObject({ id: ID, content: 'last words' });
  });

  it("never touches another person's note", async () => {
    const { service, prisma } = buildService();
    prisma.note.create.mockRejectedValueOnce(taken);
    prisma.note.findFirst.mockResolvedValueOnce(null);

    await expect(service.create('user-2', { id: ID, title: 'Note', content: 'x' })).rejects.toThrow('Note not found');
    expect(prisma.note.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: ID, userId: 'user-2' } }));
    expect(prisma.note.update).not.toHaveBeenCalled();
  });

  it('other faults stay faults', async () => {
    const { service, prisma } = buildService();
    prisma.note.create.mockRejectedValueOnce(new Error('disk full'));

    await expect(service.create('user-1', { id: ID, title: 'Note', content: 'x' })).rejects.toThrow('disk full');
  });
});
