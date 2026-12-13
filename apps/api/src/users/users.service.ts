import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash } from 'node:crypto';
import { PUBLIC_USER_SELECT } from './public-user';
import { PrismaService } from '../prisma/prisma.service';
import type { UpdateUserDto } from './dto/update-user.dto';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { DeleteAccountDto } from './dto/delete-account.dto';

function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async getById(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PUBLIC_USER_SELECT,
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async update(userId: string, dto: UpdateUserDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
        ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
        ...(dto.themePreference !== undefined ? { themePreference: dto.themePreference } : {}),
      },
      select: PUBLIC_USER_SELECT,
    });
  }

  /** Every record that belongs to the user, with credential material stripped. */
  async exportData(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: PUBLIC_USER_SELECT });
    if (!user) throw new NotFoundException('User not found');

    const [
      tasks,
      projects,
      projectMemberships,
      events,
      notes,
      reminders,
      notifications,
      tags,
      activityLogs,
      integrationAccounts,
      messages,
      emailMessages,
      dailyBriefings,
      timeEntries,
      sessions,
      oauthAccounts,
      habits,
      habitLogs,
    ] = await Promise.all([
      this.prisma.task.findMany({ where: { userId } }),
      this.prisma.project.findMany({ where: { ownerId: userId } }),
      this.prisma.projectMember.findMany({ where: { userId } }),
      this.prisma.calendarEvent.findMany({ where: { userId } }),
      this.prisma.note.findMany({ where: { userId } }),
      this.prisma.reminder.findMany({ where: { userId } }),
      this.prisma.notification.findMany({ where: { userId } }),
      this.prisma.tag.findMany({ where: { userId } }),
      this.prisma.activityLog.findMany({ where: { userId } }),
      this.prisma.integrationAccount.findMany({
        where: { userId },
        select: {
          id: true,
          integrationId: true,
          status: true,
          externalAccountId: true,
          scope: true,
          expiresAt: true,
          lastSyncedAt: true,
          lastError: true,
        },
      }),
      this.prisma.message.findMany({ where: { userId } }),
      this.prisma.emailMessage.findMany({ where: { userId } }),
      this.prisma.dailyBriefing.findMany({ where: { userId } }),
      this.prisma.timeEntry.findMany({ where: { userId } }),
      this.prisma.session.findMany({
        where: { userId },
        select: {
          id: true,
          userAgent: true,
          ipAddress: true,
          expiresAt: true,
          createdAt: true,
          revokedAt: true,
        },
      }),
      this.prisma.oAuthAccount.findMany({
        where: { userId },
        select: { provider: true, email: true, createdAt: true },
      }),
      this.prisma.habit.findMany({ where: { userId } }),
      this.prisma.habitLog.findMany({ where: { userId } }),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      user,
      tasks,
      projects,
      projectMemberships,
      events,
      notes,
      reminders,
      notifications,
      tags,
      activityLogs,
      integrationAccounts,
      messages,
      emailMessages,
      dailyBriefings,
      timeEntries,
      sessions,
      oauthAccounts,
      habits,
      habitLogs,
    };
  }

  /**
   * Permanently delete the account and everything that cascades from it.
   * Password accounts must re-enter the password; Google-only accounts confirm
   * with the literal string DELETE.
   */
  async deleteAccount(userId: string, dto: DeleteAccountDto, sudoFresh = false) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true, oauthAccounts: { select: { id: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    if (sudoFresh) {
      // Step-up already proven via POST /auth/sudo within the last 10 minutes.
    } else if (dto.password) {
      const ok = await argon2.verify(user.passwordHash, dto.password).catch(() => false);
      if (!ok) throw new UnauthorizedException('Password is incorrect');
    } else if (!(user.oauthAccounts.length > 0 && dto.confirm === 'DELETE')) {
      throw new BadRequestException('Password confirmation is required');
    }

    await this.prisma.user.delete({ where: { id: userId } });
    return null;
  }

  async listSessions(userId: string, currentToken?: string) {
    const currentHash = currentToken ? hashToken(currentToken) : null;
    const sessions = await this.prisma.session.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        tokenHash: true,
        userAgent: true,
        ipAddress: true,
        expiresAt: true,
        createdAt: true,
        revokedAt: true,
      },
    });
    return sessions.map(({ tokenHash, ...rest }) => ({
      ...rest,
      current: tokenHash === currentHash,
    }));
  }

  async revokeSession(userId: string, sessionId: string) {
    const result = await this.prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) throw new NotFoundException('Session not found');
    return null;
  }

  async revokeOtherSessions(userId: string, currentToken: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, tokenHash: { not: hashToken(currentToken) } },
      data: { revokedAt: new Date() },
    });
    return null;
  }

  async changePassword(userId: string, dto: ChangePasswordDto, currentToken?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const ok = await argon2.verify(user.passwordHash, dto.currentPassword).catch(() => false);
    if (!ok) throw new UnauthorizedException('Current password is incorrect');

    const passwordHash = await argon2.hash(dto.newPassword);
    const currentHash = currentToken ? hashToken(currentToken) : null;

    const ops: unknown[] = [
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.session.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(currentHash ? { tokenHash: { not: currentHash } } : {}),
        },
        data: { revokedAt: new Date() },
      }),
    ];
    if (currentHash) {
      // Proving the current password is a step-up: mark this session sudo-fresh.
      ops.push(
        this.prisma.session.updateMany({
          where: { tokenHash: currentHash, userId, revokedAt: null },
          data: { sudoVerifiedAt: new Date() },
        }),
      );
    }
    await this.prisma.$transaction(ops as never);

    return { success: true, data: null };
  }
}
