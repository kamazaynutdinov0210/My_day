import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { ConflictException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

describe('AuthService', () => {
  it('prevents account enumeration on forgot password request', async () => {
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(null), // Non-existent user
      },
      passwordResetToken: {
        create: vi.fn(),
      },
    };
    const service = new AuthService(prisma as never);

    const result = await service.forgotPassword({ email: 'nonexistent@example.com' });
    expect(result.success).toBe(true);
    expect(result.data?.message).toContain('If that email is registered');
    expect(prisma.passwordResetToken.create).not.toHaveBeenCalled();
  });

  it('creates single-use hashed reset token for existing user', async () => {
    const user = { id: 'u-1', email: 'alice@example.com' };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue(user),
      },
      passwordResetToken: {
        create: vi.fn().mockResolvedValue({ id: 'tok-1' }),
      },
    };
    const service = new AuthService(prisma as never);

    const result = await service.forgotPassword({ email: 'alice@example.com' });
    expect(result.success).toBe(true);
    expect(prisma.passwordResetToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'u-1',
        tokenHash: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    });
  });

  it('rejects password reset when token is expired or invalid', async () => {
    const prisma = {
      passwordResetToken: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const service = new AuthService(prisma as never);

    await expect(
      service.resetPassword({ token: 'invalid-token-12345', password: 'NewSecurePassword123!' }),
    ).rejects.toThrow('Password reset token is invalid, expired, or already used');
  });

  it('resets password, marks token used, and invalidates all existing sessions', async () => {
    const tokenRecord = {
      id: 'tok-1',
      userId: 'u-1',
      tokenHash: 'somehash',
      expiresAt: new Date(Date.now() + 100000),
      usedAt: null,
    };
    const prisma = {
      passwordResetToken: {
        findFirst: vi.fn().mockResolvedValue(tokenRecord),
        update: vi.fn().mockResolvedValue({ ...tokenRecord, usedAt: new Date() }),
      },
      user: {
        update: vi.fn().mockResolvedValue({ id: 'u-1' }),
      },
      session: {
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      $transaction: vi.fn().mockImplementation((promises) => Promise.all(promises)),
    };
    const service = new AuthService(prisma as never);

    const res = await service.resetPassword({
      token: 'valid-token',
      password: 'BrandNewPassword2026!',
    });

    expect(res.success).toBe(true);
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u-1' },
        data: expect.objectContaining({ passwordHash: expect.stringContaining('$argon2') }),
      }),
    );
    expect(prisma.passwordResetToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tok-1' },
        data: expect.objectContaining({ usedAt: expect.any(Date) }),
      }),
    );
    expect(prisma.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u-1', revokedAt: null },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );
  });

  // SEC-01: Google OAuth security tests
  describe('googleAuth', () => {
    const mockResponse = { cookie: vi.fn(), clearCookie: vi.fn() };
    const mockGooglePayload = {
      sub: 'google-sub-123',
      email: 'googleuser@gmail.com',
      email_verified: true,
      name: 'Google User',
      picture: 'https://example.com/avatar.jpg',
    };

    const createMockPrisma = (overrides = {}) => ({
      oAuthAccount: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({
          id: 'u-google',
          email: 'googleuser@gmail.com',
          name: 'Google User',
          passwordHash: 'dummy',
        }),
      },
      session: {
        create: vi.fn().mockResolvedValue({ id: 's-1' }),
      },
      ...overrides,
    });

    it('rejects when GOOGLE_CLIENT_ID is not configured (503)', async () => {
      const service = new AuthService(createMockPrisma() as never);
      await expect(service.googleAuth({ credential: 'some-token' }, mockResponse as never))
        .rejects.toThrow(ServiceUnavailableException);
    });

    it('rejects invalid/unsigned Google credential', async () => {
      const prisma = createMockPrisma();
      const service = new AuthService(prisma as never);
      // Manually inject a googleClient that will reject
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockRejectedValue(new Error('Invalid token')),
      };
      await expect(service.googleAuth({ credential: 'invalid-token' }, mockResponse as never))
        .rejects.toThrow(UnauthorizedException);
    });

    it('rejects credential with unverified email', async () => {
      const prisma = createMockPrisma();
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => ({ ...mockGooglePayload, email_verified: false }),
        }),
      };
      await expect(service.googleAuth({ credential: 'valid-token' }, mockResponse as never))
        .rejects.toThrow(UnauthorizedException);
    });

    it('creates new user with verified email when Google account is new', async () => {
      const prisma = createMockPrisma();
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => mockGooglePayload,
        }),
      };

      const res = await service.googleAuth({ credential: 'valid-token' }, mockResponse as never);

      expect(res.success).toBe(true);
      expect(res.data.user.email).toBe('googleuser@gmail.com');
      expect(mockResponse.cookie).toHaveBeenCalledWith(
        'my_day_session',
        expect.any(String),
        expect.objectContaining({ httpOnly: true }),
      );
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ emailVerified: true }),
        }),
      );
    });

    it('links Google to existing user only when email is verified', async () => {
      const existingUser = { id: 'u-existing', email: 'googleuser@gmail.com', emailVerified: true };
      const prisma = createMockPrisma({
        oAuthAccount: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) },
        user: { findUnique: vi.fn().mockResolvedValue(existingUser) },
      });
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => mockGooglePayload,
        }),
      };

      const res = await service.googleAuth({ credential: 'valid-token' }, mockResponse as never);

      expect(res.success).toBe(true);
      expect(prisma.oAuthAccount.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ userId: 'u-existing' }) }),
      );
    });

    it('rejects linking Google to existing user with unverified email', async () => {
      const existingUser = { id: 'u-existing', email: 'googleuser@gmail.com', emailVerified: false };
      const prisma = createMockPrisma({
        oAuthAccount: { findUnique: vi.fn().mockResolvedValue(null) },
        user: { findUnique: vi.fn().mockResolvedValue(existingUser) },
      });
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => mockGooglePayload,
        }),
      };

      await expect(service.googleAuth({ credential: 'valid-token' }, mockResponse as never))
        .rejects.toThrow(ConflictException);
    });

    it('logs in existing OAuth account', async () => {
      const existingUser = { id: 'u-oauth', email: 'googleuser@gmail.com', emailVerified: true };
      const prisma = createMockPrisma({
        oAuthAccount: {
          findUnique: vi.fn().mockResolvedValue({ user: existingUser, providerUserId: 'google-sub-123' }),
        },
      });
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => mockGooglePayload,
        }),
      };

      const res = await service.googleAuth({ credential: 'valid-token' }, mockResponse as never);

      expect(res.success).toBe(true);
      expect(res.data.user.id).toBe('u-oauth');
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('R1 inverted: does not issue a session when no Google credential is provided', async () => {
      const prisma = createMockPrisma();
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockRejectedValue(new Error('missing credential')),
      };

      await expect(
        service.googleAuth({} as never, mockResponse as never),
      ).rejects.toThrow(UnauthorizedException);
      expect(prisma.session.create).not.toHaveBeenCalled();
      expect(prisma.oAuthAccount.create).not.toHaveBeenCalled();
    });
  });
});