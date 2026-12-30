import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AiService } from './ai.service';
import type { AIConfirmActionRequest } from '@my-day/types';

function makeService() {
  const prisma = {
    user: { findUnique: vi.fn().mockResolvedValue({ timezone: 'Asia/Tashkent' }) },
    note: { findFirst: vi.fn() },
    message: { findFirst: vi.fn() },
    emailMessage: { findFirst: vi.fn() },
  };
  const tasks = { create: vi.fn().mockResolvedValue({ id: 'task-1' }) };
  const calendar = { create: vi.fn().mockResolvedValue({ id: 'event-1' }) };
  const reminders = { create: vi.fn().mockResolvedValue({ id: 'reminder-1' }) };
  const habits = { create: vi.fn().mockResolvedValue({ id: 'habit-1' }) };
  const provider = {
    generateText: vi.fn().mockResolvedValue({ text: 'summary', provider: 'openai', model: 'gpt-4o-mini' }),
  };
  const service = new AiService(
    prisma as never,
    tasks as never,
    calendar as never,
    reminders as never,
    habits as never,
    provider as never,
  );
  return { service, prisma, tasks, calendar, reminders, habits, provider };
}

function confirmRequest(overrides: Partial<AIConfirmActionRequest> = {}): AIConfirmActionRequest {
  return {
    action: { type: 'create_task', input: { title: 'Buy milk' } },
    confirmed: true,
    ...overrides,
  } as AIConfirmActionRequest;
}

describe('AiService', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('confirm', () => {
    it('does nothing until the user confirms', async () => {
      const { service, tasks } = makeService();

      await expect(service.confirm('u-1', confirmRequest({ confirmed: false }))).resolves.toBeNull();
      expect(tasks.create).not.toHaveBeenCalled();
    });

    it('creates a task with a re-validated payload', async () => {
      const { service, tasks } = makeService();

      await service.confirm(
        'u-1',
        confirmRequest({
          action: { type: 'create_task', input: { title: 'Buy milk', priority: 'HIGH' } },
        }),
      );

      expect(tasks.create).toHaveBeenCalledWith(
        'u-1',
        expect.objectContaining({ title: 'Buy milk', priority: 'HIGH' }),
      );
    });

    it('rejects invalid AI input instead of passing it through', async () => {
      const { service, tasks } = makeService();

      await expect(
        service.confirm('u-1', confirmRequest({ action: { type: 'create_task', input: { title: '' } } })),
      ).rejects.toThrow(BadRequestException);
      expect(tasks.create).not.toHaveBeenCalled();
    });

    it('rejects unknown fields so an assistant cannot smuggle ownership', async () => {
      const { service, tasks } = makeService();

      await expect(
        service.confirm(
          'u-1',
          confirmRequest({
            action: { type: 'create_task', input: { title: 'Buy milk', userId: 'attacker' } as never },
          }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(tasks.create).not.toHaveBeenCalled();
    });

    it('rejects a reminder with an invalid date', async () => {
      const { service, reminders } = makeService();

      await expect(
        service.confirm(
          'u-1',
          confirmRequest({ action: { type: 'create_reminder', input: { title: 'Ping', remindAt: 'soon' } } }),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(reminders.create).not.toHaveBeenCalled();
    });

    it('rejects unsupported action types', async () => {
      const { service } = makeService();

      await expect(
        service.confirm('u-1', confirmRequest({ action: { type: 'drop_tables', input: {} } as never })),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates a habit through the shared re-validation path', async () => {
      const { service, habits } = makeService();

      const result = await service.confirm(
        'u-1',
        confirmRequest({ action: { type: 'create_habit', input: { name: 'Meditation', scheduleDays: [6] } } }),
      );

      expect(habits.create).toHaveBeenCalledWith('u-1', expect.objectContaining({ name: 'Meditation' }));
      expect(result).toEqual({ id: 'habit-1' });
    });

    it('rejects an invalid habit payload instead of passing it through', async () => {
      const { service, habits } = makeService();

      await expect(
        service.confirm('u-1', confirmRequest({ action: { type: 'create_habit', input: { name: '' } } })),
      ).rejects.toThrow(BadRequestException);
      expect(habits.create).not.toHaveBeenCalled();
    });
  });

  describe('chat', () => {
    it('proposes a habit creation when the user asks for one', async () => {
      const { service, provider } = makeService();
      vi.stubEnv('OPENAI_API_KEY', '');

      const result = await service.chat('u-1', { message: 'add a meditation habit' });

      expect(result.proposedAction).toMatchObject({ type: 'create_habit', input: { name: 'Add a meditation habit', scheduleDays: [] } });
      expect(result).toMatchObject({ reply: expect.stringContaining('proposed action'), notice: 'local' });
      expect(provider.generateText).not.toHaveBeenCalled();
    });

    it('reads times in the timezone of the person', async () => {
      const { service, prisma } = makeService();
      prisma.user.findUnique.mockResolvedValue({ timezone: 'America/New_York' });
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-26T15:33:20Z') });

      const result = await service.chat('u-1', { message: 'Meeting tomorrow at 10' });

      expect(result.proposedAction?.input).toMatchObject({ startAt: '2026-12-27T15:00:00.000Z' });
      vi.useRealTimers();
    });

    it('answers with the provider when there is one, and still only proposes', async () => {
      const { service, provider } = makeService();
      vi.stubEnv('OPENAI_API_KEY', 'test-key');
      provider.generateText.mockResolvedValue({ text: ' Here you go. ', provider: 'openai-compatible', model: 'm' });

      const result = await service.chat('u-1', { message: 'task: buy milk' });

      expect(result.reply).toBe('Here you go.');
      expect(result.notice).toBeUndefined();
      expect(result.proposedAction?.type).toBe('create_task');
    });

    it('says when the provider cannot be reached, and keeps the proposal', async () => {
      const { service, provider } = makeService();
      vi.stubEnv('OPENAI_API_KEY', 'test-key');
      provider.generateText.mockRejectedValue(new Error('AI provider request failed'));

      expect(await service.chat('u-1', { message: 'task: buy milk' })).toMatchObject({ notice: 'offline', proposedAction: { type: 'create_task' } });
      expect(await service.chat('u-1', { message: 'hello' })).toMatchObject({ notice: 'offline', proposedAction: null });
    });
  });

  describe('summarize', () => {
    it('requires the AI provider to be configured', async () => {
      const { service } = makeService();
      vi.stubEnv('OPENAI_API_KEY', '');

      await expect(
        service.summarize('u-1', { entityType: 'note', entityId: 'note-1' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('looks the entity up inside the caller\'s scope', async () => {
      const { service, prisma, provider } = makeService();
      vi.stubEnv('OPENAI_API_KEY', 'test-key');
      prisma.note.findFirst.mockResolvedValue({ content: 'A note body' });

      const result = await service.summarize('u-1', { entityType: 'note', entityId: 'note-1' });

      expect(prisma.note.findFirst).toHaveBeenCalledWith({ where: { id: 'note-1', userId: 'u-1' } });
      expect(provider.generateText).toHaveBeenCalledWith(
        expect.objectContaining({ prompt: expect.stringContaining('A note body') }),
      );
      expect(result.text).toBe('summary');
    });
  });
});
