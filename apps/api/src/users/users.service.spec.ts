import { describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { UsersService } from './users.service';

function prismaMock<T extends Record<string, unknown>>(overrides: T = {} as T) {
  return Object.assign(
    {
      user: {
        findUnique: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
      },
      session: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: vi.fn().mockImplementation(async (ops: unknown[]) => Promise.all(ops)),
    },
    overrides,
  );
}

describe('UsersService', () => {
  describe('deleteAccount', () => {
    it('requires the password for a password account', async () => {
      const passwordHash = await argon2.hash('correct horse battery staple');
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash, oauthAccounts: [] });
      const service = new UsersService(prisma as never);

      await expect(service.deleteAccount('u-1', {})).rejects.toThrow(BadRequestException);
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('rejects an incorrect password without deleting', async () => {
      const passwordHash = await argon2.hash('correct horse battery staple');
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash, oauthAccounts: [] });
      const service = new UsersService(prisma as never);

      await expect(service.deleteAccount('u-1', { password: 'wrong password' })).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.delete).not.toHaveBeenCalled();
    });

    it('deletes the account when the password is correct', async () => {
      const passwordHash = await argon2.hash('correct horse battery staple');
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash, oauthAccounts: [] });
      const service = new UsersService(prisma as never);

      await service.deleteAccount('u-1', { password: 'correct horse battery staple' });
      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u-1' } });
    });

    it('lets a Google-only account confirm with DELETE', async () => {
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash: 'unusable', oauthAccounts: [{ id: 'o-1' }] });
      const service = new UsersService(prisma as never);

      await service.deleteAccount('u-1', { confirm: 'DELETE' });
      expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u-1' } });
    });
  });

  describe('sessions', () => {
    it('never returns token hashes and marks the current session', async () => {
      const prisma = prismaMock();
      prisma.session.findMany.mockResolvedValue([
        {
          id: 's-1',
          tokenHash: 'hash-current',
          userAgent: 'test',
          ipAddress: '127.0.0.1',
          expiresAt: new Date(),
          createdAt: new Date(),
          revokedAt: null,
        },
      ]);
      const service = new UsersService(prisma as never);
      const tokenHash = (await import('node:crypto')).createHash('sha256').update('token').digest('hex');
      prisma.session.findMany.mockResolvedValue([
        {
          id: 's-1',
          tokenHash,
          userAgent: 'test',
          ipAddress: '127.0.0.1',
          expiresAt: new Date(),
          createdAt: new Date(),
          revokedAt: null,
        },
      ]);

      const sessions = await service.listSessions('u-1', 'token');

      expect(sessions[0]).not.toHaveProperty('tokenHash');
      expect(sessions[0]?.current).toBe(true);
    });

    it('refuses to revoke a session that is not the user\'s', async () => {
      const prisma = prismaMock();
      prisma.session.updateMany.mockResolvedValue({ count: 0 });
      const service = new UsersService(prisma as never);

      await expect(service.revokeSession('u-1', 'other')).rejects.toThrow('Session not found');
    });
  });

  describe('changePassword', () => {
    it('rejects a wrong current password', async () => {
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash: await argon2.hash('old password') });
      const service = new UsersService(prisma as never);

      await expect(
        service.changePassword('u-1', { currentPassword: 'nope', newPassword: 'a-new-password' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('updates the hash and revokes other sessions', async () => {
      const prisma = prismaMock();
      prisma.user.findUnique.mockResolvedValue({ passwordHash: await argon2.hash('old password') });
      const service = new UsersService(prisma as never);

      await service.changePassword(
        'u-1',
        { currentPassword: 'old password', newPassword: 'a-new-password' },
        'current-token',
      );

      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'u-1' } }),
      );
      expect(prisma.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ userId: 'u-1', tokenHash: { not: expect.any(String) } }),
        }),
      );
    });
  });

  describe('exportData', () => {
    it('does not expose integration tokens or session hashes', async () => {
      const prisma = prismaMock({
        task: { findMany: vi.fn().mockResolvedValue([]) },
        project: { findMany: vi.fn().mockResolvedValue([]) },
        projectMember: { findMany: vi.fn().mockResolvedValue([]) },
        calendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
        note: { findMany: vi.fn().mockResolvedValue([]) },
        reminder: { findMany: vi.fn().mockResolvedValue([]) },
        notification: { findMany: vi.fn().mockResolvedValue([]) },
        tag: { findMany: vi.fn().mockResolvedValue([]) },
        activityLog: { findMany: vi.fn().mockResolvedValue([]) },
        integrationAccount: { findMany: vi.fn().mockResolvedValue([]) },
        message: { findMany: vi.fn().mockResolvedValue([]) },
        emailMessage: { findMany: vi.fn().mockResolvedValue([]) },
        dailyBriefing: { findMany: vi.fn().mockResolvedValue([]) },
        timeEntry: { findMany: vi.fn().mockResolvedValue([]) },
        session: { findMany: vi.fn().mockResolvedValue([]) },
        oAuthAccount: { findMany: vi.fn().mockResolvedValue([]) },
        habit: { findMany: vi.fn().mockResolvedValue([]) },
        habitLog: { findMany: vi.fn().mockResolvedValue([]) },
      });
      prisma.user.findUnique.mockResolvedValue({ id: 'u-1', email: 'a@example.com' });
      const service = new UsersService(prisma as never);

      await service.exportData('u-1');

      expect(prisma.integrationAccount.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.not.objectContaining({ accessTokenEnc: true, refreshTokenEnc: true }),
        }),
      );
      expect(prisma.session.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.not.objectContaining({ tokenHash: true }),
        }),
      );
    });
  });
});
