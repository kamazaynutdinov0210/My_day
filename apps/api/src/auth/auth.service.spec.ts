import { describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import * as argon2 from 'argon2';
import type { OAuth2Client } from 'google-auth-library';
import { AuthService } from './auth.service';
import { encryptTotpSecret, generateTotpSecret, hashBackupCode, normalizeCode, totpCode } from './totp';
import { ConflictException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';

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
      outboundEmail: {
        create: vi.fn().mockResolvedValue({ id: 'mail-1' }),
      },
      $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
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
    // V2-16: token and its email commit in one transaction, link in fragment.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    const mailArg = prisma.outboundEmail.create.mock.calls[0][0] as { data: { subject: string; bodyText: string } };
    expect(mailArg.data.subject).toContain('Reset');
    expect(mailArg.data.bodyText).toMatch(/#token=[0-9a-f]{64}/);
    expect(mailArg.data.bodyText).not.toMatch(/\?token=/);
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

  // §4 item 2: registration must not reveal whether an email is taken
  describe('register (no account enumeration)', () => {
    const response = { cookie: vi.fn(), clearCookie: vi.fn() };

    const NEUTRAL = {
      success: true,
      data: { message: 'If this email can be registered, a verification link is on its way.' },
    };

    it('returns the neutral 201 for an already-registered email, issuing no session and sending nothing', async () => {
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({ id: 'u-existing', email: 'taken@example.com' }),
          create: vi.fn(),
        },
        session: { create: vi.fn() },
        emailVerificationToken: { create: vi.fn() },
        outboundEmail: { create: vi.fn() },
        $transaction: vi.fn(),
      };
      const service = new AuthService(prisma as never);
      const res = await service.register(
        { name: 'New Person', email: 'Taken@Example.com ', password: 'Str0ng!Passw0rd' } as never,
        response as never,
      );
      expect(res).toEqual(NEUTRAL);
      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.session.create).not.toHaveBeenCalled();
      expect(prisma.outboundEmail.create).not.toHaveBeenCalled();
      expect(response.cookie).not.toHaveBeenCalled();
    });

    it('creates the account, queues verification, and returns the identical neutral 201 for a fresh email', async () => {
      const newUser = { id: 'u-new', email: 'fresh@example.com', name: 'Fresh' };
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue(newUser),
        },
        session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
        emailVerificationToken: { create: vi.fn().mockResolvedValue({ id: 't-1' }) },
        outboundEmail: { create: vi.fn().mockResolvedValue({ id: 'm-1' }) },
        $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
      };
      const service = new AuthService(prisma as never);
      const res = await service.register(
        { name: 'Fresh', email: 'fresh@example.com', password: 'Str0ng!Passw0rd', timezone: 'Asia/Tashkent' } as never,
        response as never,
      );
      // Byte-identical to the duplicate-email branch: no enumeration oracle.
      expect(res).toEqual(NEUTRAL);
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ email: 'fresh@example.com', passwordHash: expect.stringContaining('$argon2') }),
        }),
      );
      expect(prisma.session.create).not.toHaveBeenCalled();
      expect(response.cookie).not.toHaveBeenCalled();
    });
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

    describe('says in the log why Google refused', () => {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const now = Math.floor(Date.now() / 1000);
      const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const token = (over: object = {}) => {
        const person = { iss: 'accounts.google.com', aud: 'our-app', email: 'alex@example.com', name: 'Alex', iat: now, exp: now + 600 };
        const signed = `${part({ alg: 'RS256', kid: 'key-1' })}.${part({ ...person, ...over })}`;
        return `${signed}.${sign('sha256', Buffer.from(signed), privateKey).toString('base64url')}`;
      };
      const answer = { headers: new Headers(), data: { 'key-1': publicKey.export({ type: 'spki', format: 'pem' }) } };

      // Google's own library does the checks, only its request for the keys of Google is answered here:
      // its messages carry the token or what is in it.
      it.each([
        ['Failed to retrieve verification certificates', token(), null],
        ['Invalid token signature', token().replace(/[^.]+$/, token({ name: 'Kim' }).split('.')[2]), answer],
        ['Token used too early', token({ iat: now + 5000, exp: now + 6000 }), answer],
        ['Token used too late', token({ iat: now - 6000, exp: now - 5000 }), answer],
        ['Wrong recipient', token({ aud: 'another-app' }), answer],
        ['other reason', 'not-a-token', answer],
      ])('%s: without the token and the person', async (reason, credential, keys) => {
        vi.stubEnv('GOOGLE_CLIENT_ID', 'our-app');
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        try {
          const service = new AuthService({} as never);
          const request = keys ? vi.fn().mockResolvedValue(keys) : vi.fn().mockRejectedValue(new Error('no connection'));
          Object.assign((service as unknown as { googleClient: OAuth2Client }).googleClient, { transporter: { request } });
          await expect(service.googleAuth({ credential }, mockResponse as never)).rejects.toThrow(UnauthorizedException);
          expect(warn.mock.calls).toEqual([[`Google ID token verification failed: ${reason}`]]);
        } finally {
          warn.mockRestore();
          vi.unstubAllEnvs();
        }
      });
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
      expect((res.data as { user: { email: string } }).user.email).toBe('googleuser@gmail.com');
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

    it('does not auto-link Google to an existing password account (V2 invariant)', async () => {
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

      await expect(service.googleAuth({ credential: 'valid-token' }, mockResponse as never))
        .rejects.toThrow(ConflictException);
      expect(prisma.oAuthAccount.create).not.toHaveBeenCalled();
      expect(prisma.session.create).not.toHaveBeenCalled();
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
      expect((res.data as { user: { id: string } }).user.id).toBe('u-oauth');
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

  // V2-05: TOTP second factor
  describe('two-factor login', () => {
    const TOTP_KEY = 'test-two-factor-encryption-key-material';
    const plainSecret = generateTotpSecret();
    const response = { cookie: vi.fn(), clearCookie: vi.fn() };

    const totpUser = {
      id: 'u-2fa',
      email: 'two@example.com',
      name: 'Two',
      passwordHash: 'unused-in-totp-step',
      totpSecretEnc: encryptTotpSecret(plainSecret, TOTP_KEY),
      totpEnabledAt: new Date(),
      totpLastCounter: 0,
    };

    function makePrisma(overrides: Record<string, unknown> = {}) {
      const prisma: Record<string, any> = {
        totpLoginChallenge: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'ch-1',
            tokenHash: createHash('sha256').update('raw-challenge-token').digest('hex'),
            attempts: 0,
            expiresAt: new Date(Date.now() + 600_000),
            usedAt: null,
            user: totpUser,
          }),
          update: vi.fn().mockResolvedValue({}),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        totpBackupCode: {
          findFirst: vi.fn().mockResolvedValue(null),
          update: vi.fn().mockResolvedValue({}),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        user: {
          update: vi.fn().mockResolvedValue({}),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
        // Support both the array form and the interactive callback form.
        $transaction: vi.fn().mockImplementation(async (arg: unknown) => {
          if (typeof arg === 'function') {
            return (arg as (tx: unknown) => Promise<unknown>)(prisma);
          }
          return Promise.all(arg as Promise<unknown>[]);
        }),
        ...overrides,
      };
      return prisma;
    }

    it('login returns a challenge instead of a session for 2FA users', async () => {
      const passwordHash = await argon2.hash('correct-password-1');
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({ ...totpUser, passwordHash }),
        },
        totpLoginChallenge: {
          create: vi.fn().mockResolvedValue({ id: 'ch-9' }),
        },
        session: { create: vi.fn() },
      };
      const service = new AuthService(prisma as never);
      const res = await service.login(
        { email: 'two@example.com', password: 'correct-password-1' },
        response as never,
      );
      expect(res.data).toMatchObject({ requiresTotp: true, challengeId: 'ch-9' });
      expect((res.data as { challengeToken: string }).challengeToken).toHaveLength(64);
      expect(prisma.session.create).not.toHaveBeenCalled();
      expect(response.cookie).not.toHaveBeenCalled();
    });

    it('completes login with a valid TOTP code and issues a session', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = TOTP_KEY;
      try {
        const prisma = makePrisma();
        const service = new AuthService(prisma as never);
        const res = await service.loginTotp(
          { challengeId: 'ch-1', challengeToken: 'raw-challenge-token', code: totpCode(plainSecret, Date.now()) },
          response as never,
        );
        expect(res.success).toBe(true);
        expect(prisma.session.create).toHaveBeenCalledTimes(1);
        expect(response.cookie).toHaveBeenCalledWith(
          'my_day_session',
          expect.any(String),
          expect.objectContaining({ httpOnly: true }),
        );
        // Credential material never leaves the service.
        const user = (res.data as { user: Record<string, unknown> }).user;
        expect(user).not.toHaveProperty('totpSecretEnc');
        expect(user).not.toHaveProperty('passwordHash');
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('accepts a one-time backup code as the second factor', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = TOTP_KEY;
      try {
        const prisma = makePrisma({
          totpBackupCode: {
            findFirst: vi.fn().mockResolvedValue({ id: 'b-1' }),
            update: vi.fn().mockResolvedValue({}),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
        });
        const service = new AuthService(prisma as never);
        const res = await service.loginTotp(
          { challengeId: 'ch-1', challengeToken: 'raw-challenge-token', code: 'AAAA-BBBBBB' },
          response as never,
        );
        expect(res.success).toBe(true);
        expect(prisma.session.create).toHaveBeenCalledTimes(1);
        // F-T1: lookup is by keyed HMAC (legacy hash only as a one-time fallback).
        const lookupWhere = (prisma.totpBackupCode.findFirst as ReturnType<typeof vi.fn>).mock.calls[0][0].where;
        expect(lookupWhere.OR).toEqual([
          { codeHash: hashBackupCode('AAAABBBBBB', TOTP_KEY) },
          { codeHash: createHash('sha256').update('AAAABBBBBB').digest('hex') },
        ]);
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('F-T3: two concurrent redemptions of one backup code — exactly one succeeds', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = TOTP_KEY;
      try {
        // Stateful fake: the conditional updateMany claims flip shared state
        // synchronously, exactly like WHERE usedAt IS NULL .. count checks
        // under real concurrency.
        const state = { challengeUsed: false, backupUsed: false };
        const prisma: Record<string, any> = {
          totpLoginChallenge: {
            findUnique: vi.fn().mockResolvedValue({
              id: 'ch-1',
              tokenHash: createHash('sha256').update('raw-challenge-token').digest('hex'),
              attempts: 0,
              expiresAt: new Date(Date.now() + 600_000),
              usedAt: null,
              user: totpUser,
            }),
            update: vi.fn().mockResolvedValue({}),
            updateMany: vi.fn().mockImplementation(async () => {
              if (state.challengeUsed) return { count: 0 };
              state.challengeUsed = true;
              return { count: 1 };
            }),
          },
          totpBackupCode: {
            // Both racers find the still-unused code; the conditional
            // redemption below is the real gate.
            findFirst: vi.fn().mockResolvedValue({ id: 'b-1' }),
            updateMany: vi.fn().mockImplementation(async () => {
              if (state.backupUsed) return { count: 0 };
              state.backupUsed = true;
              return { count: 1 };
            }),
          },
          user: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
          session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
          $transaction: vi.fn().mockImplementation(async (arg: unknown) => {
            if (typeof arg === 'function') {
              return (arg as (tx: unknown) => Promise<unknown>)(prisma);
            }
            return Promise.all(arg as Promise<unknown>[]);
          }),
        };
        const service = new AuthService(prisma as never);
        const attempt = () =>
          service.loginTotp(
            { challengeId: 'ch-1', challengeToken: 'raw-challenge-token', code: 'AAAA-BBBBBB' },
            response as never,
          );
        const results = await Promise.allSettled([attempt(), attempt()]);
        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r) => r.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(UnauthorizedException);
        expect(prisma.session.create).toHaveBeenCalledTimes(1);
        expect(state.backupUsed).toBe(true);
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('increments challenge attempts and rejects a wrong code', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = TOTP_KEY;
      try {
        const prisma = makePrisma();
        const service = new AuthService(prisma as never);
        await expect(
          service.loginTotp(
            { challengeId: 'ch-1', challengeToken: 'raw-challenge-token', code: 'invalid!' },
            response as never,
          ),
        ).rejects.toThrow(UnauthorizedException);
        expect(prisma.totpLoginChallenge.update).toHaveBeenCalledWith(
          expect.objectContaining({ data: { attempts: { increment: 1 } } }),
        );
        expect(prisma.session.create).not.toHaveBeenCalled();
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('disableTotp skips password/code checks when sudo-fresh', async () => {
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'u-2fa',
            email: 'two@example.com',
            passwordHash: 'unused',
            totpEnabledAt: new Date(),
            totpSecretEnc: 'enc',
            totpLastCounter: 0,
            oauthAccounts: [{ id: 'oa-1' }],
          }),
          update: vi.fn().mockResolvedValue({}),
        },
        totpBackupCode: { deleteMany: vi.fn().mockResolvedValue({ count: 8 }) },
        totpLoginChallenge: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
      };
      const service = new AuthService(prisma as never);
      const res = await service.disableTotp('u-2fa', { code: '000000' }, true);
      expect(res.data.enabled).toBe(false);
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ totpEnabledAt: null }) }),
      );
    });

    it('setup is unavailable without TWO_FACTOR_ENCRYPTION_KEY', async () => {
      delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({ id: 'u-1', email: 'a@b.c', totpEnabledAt: null }),
          update: vi.fn(),
        },
      };
      const service = new AuthService(prisma as never);
      await expect(service.setupTotp('u-1')).rejects.toThrow(ServiceUnavailableException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('F-T2: setup is unavailable when TWO_FACTOR_ENCRYPTION_KEY is too short', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = 'short';
      try {
        const prisma = {
          user: {
            findUnique: vi.fn().mockResolvedValue({ id: 'u-1', email: 'a@b.c', totpEnabledAt: null }),
            update: vi.fn(),
          },
        };
        const service = new AuthService(prisma as never);
        await expect(service.setupTotp('u-1')).rejects.toThrow(ServiceUnavailableException);
        expect(prisma.user.update).not.toHaveBeenCalled();
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('F-T1: confirmTotp stores keyed HMAC backup-code hashes, never unsalted SHA-256', async () => {
      process.env.TWO_FACTOR_ENCRYPTION_KEY = TOTP_KEY;
      try {
        const pendingUser = {
          id: 'u-2fa',
          email: 'two@example.com',
          totpEnabledAt: null,
          totpSecretEnc: encryptTotpSecret(plainSecret, TOTP_KEY),
          totpLastCounter: 0,
        };
        const createMany = vi.fn().mockResolvedValue({ count: 8 });
        const prisma = {
          user: {
            findUnique: vi.fn().mockResolvedValue(pendingUser),
            update: vi.fn().mockResolvedValue({}),
          },
          totpBackupCode: {
            deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
            createMany,
          },
          // Array-form transaction: execute the already-built op promises.
          $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
        };
        const service = new AuthService(prisma as never);
        const res = await service.confirmTotp('u-2fa', { code: totpCode(plainSecret, Date.now()) });
        expect(res.data.enabled).toBe(true);
        const storedHashes = (createMany.mock.calls[0][0] as { data: { codeHash: string }[] }).data.map((d) => d.codeHash);
        expect(storedHashes).toHaveLength(8);
        const plaintextCodes = (res.data as { backupCodes: string[] }).backupCodes;
        storedHashes.forEach((storedHash, i) => {
          expect(storedHash).toBe(hashBackupCode(normalizeCode(plaintextCodes[i]), TOTP_KEY));
          expect(storedHash).not.toBe(createHash('sha256').update(normalizeCode(plaintextCodes[i])).digest('hex'));
        });
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });
  });

  it('writes in the language of the page, and keeps the address out of the log', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const mail = { create: vi.fn().mockResolvedValue({ id: 'm-1' }) };
    const user = { id: 'u-1', email: 'alex@example.com', emailVerified: false };
    const prisma = (found: object | null) => ({
      user: { findUnique: vi.fn().mockResolvedValue(found), create: vi.fn().mockResolvedValue(user) },
      emailVerificationToken: { create: vi.fn().mockResolvedValue({ id: 't-1' }) },
      passwordResetToken: { create: vi.fn().mockResolvedValue({ id: 't-1' }) },
      outboundEmail: mail,
      $transaction: vi.fn().mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops)),
    });
    const subjects = () => mail.create.mock.calls.map(([{ data }]) => (data as { subject: string }).subject);

    await new AuthService(prisma(null) as never).register({ name: 'Alex', email: user.email, password: 'Str0ng!Passw0rd' } as never, {} as never, 'ru');
    await new AuthService(prisma(user) as never).resendEmailVerification('u-1', 'ru-RU,ru;q=0.9');
    await new AuthService(prisma(user) as never).forgotPassword({ email: user.email }, 'ru');
    expect(subjects()).toEqual(['Подтвердите почту для My Day', 'Подтвердите почту для My Day', 'Сброс пароля My Day']);
    expect(log.mock.calls.flat().join()).not.toContain('alex@');
    log.mockRestore();
  });

  describe('confirming the email address', () => {
    const row: Record<string, unknown> = { id: 'u-1', email: 'alex@example.com', name: 'Alex', passwordHash: 'hash', emailVerified: false };
    // Answers like the database: only what was asked for.
    const user = (over: object = {}) => ({
      findUnique: vi.fn(({ select }: { select?: Record<string, boolean> }) => {
        const found: Record<string, unknown> = { ...row, ...over };
        return Promise.resolve(select ? Object.fromEntries(Object.keys(select).map((key) => [key, found[key]])) : found);
      }),
    });

    it('tells the signed-in person whether it is done', async () => {
      const me = await new AuthService({ user: user() } as never).getPublicUser('u-1');
      expect(me).toMatchObject({ email: 'alex@example.com', emailVerified: false });
      expect(me).not.toHaveProperty('passwordHash');
    });

    it('sends a new link, but not to an address that is confirmed already', async () => {
      const mail = { create: vi.fn().mockResolvedValue({ id: 'm-1' }) };
      const rest = {
        outboundEmail: mail,
        emailVerificationToken: { create: vi.fn().mockResolvedValue({ id: 't-1' }) },
        $transaction: vi.fn().mockImplementation((ops: Promise<unknown>[]) => Promise.all(ops)),
      };
      await new AuthService({ user: user(), ...rest } as never).resendEmailVerification('u-1');
      expect(mail.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ toEmail: 'alex@example.com', bodyText: expect.stringMatching(/\/verify-email#token=[0-9a-f]{64}/) }),
      });

      mail.create.mockClear();
      await expect(
        new AuthService({ user: user({ emailVerified: true }), ...rest } as never).resendEmailVerification('u-1'),
      ).rejects.toThrow(ConflictException);
      expect(mail.create).not.toHaveBeenCalled();
    });
  });

  // The list "Where you are signed in" has to tell one device from another.
  describe('name of the device', () => {
    const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const response = { cookie: vi.fn(), clearCookie: vi.fn() };
    const saved = (prisma: { session: { create: ReturnType<typeof vi.fn> } }) =>
      (prisma.session.create.mock.calls[0][0] as { data: { userAgent: string | null; ipAddress?: string } }).data;

    async function passwordAccount() {
      const passwordHash = await argon2.hash('correct-password-1');
      return {
        user: { findUnique: vi.fn().mockResolvedValue({ id: 'u-1', email: 'alex@example.com', passwordHash }) },
        session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
      };
    }

    it('saves the short name and nothing else about the device', async () => {
      const prisma = await passwordAccount();
      await new AuthService(prisma as never).login(
        { email: 'alex@example.com', password: 'correct-password-1' },
        response as never,
        CHROME,
      );
      expect(saved(prisma).userAgent).toBe('Chrome, Windows');
      expect(JSON.stringify(saved(prisma))).not.toMatch(/Chrome\/|Mozilla/);
      expect(saved(prisma).ipAddress).toBeUndefined();
    });

    it.each([undefined, 'curl/8.5.0'])('signs in without a name when there is none (%s)', async (userAgent) => {
      const prisma = await passwordAccount();
      const res = await new AuthService(prisma as never).login(
        { email: 'alex@example.com', password: 'correct-password-1' },
        response as never,
        userAgent,
      );
      expect(res.success).toBe(true);
      expect(saved(prisma).userAgent).toBeNull();
    });

    it('saves it after the second step too', async () => {
      const key = 'test-two-factor-encryption-key-material';
      const secret = generateTotpSecret();
      process.env.TWO_FACTOR_ENCRYPTION_KEY = key;
      try {
        const prisma: Record<string, any> = {
          totpLoginChallenge: {
            findUnique: vi.fn().mockResolvedValue({
              id: 'ch-1',
              tokenHash: createHash('sha256').update('raw-challenge-token').digest('hex'),
              attempts: 0,
              expiresAt: new Date(Date.now() + 600_000),
              usedAt: null,
              user: { id: 'u-2fa', totpSecretEnc: encryptTotpSecret(secret, key), totpEnabledAt: new Date(), totpLastCounter: 0 },
            }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
          user: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
          session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
          $transaction: vi.fn().mockImplementation((run: (tx: unknown) => Promise<unknown>) => run(prisma)),
        };
        await new AuthService(prisma as never).loginTotp(
          { challengeId: 'ch-1', challengeToken: 'raw-challenge-token', code: totpCode(secret, Date.now()) },
          response as never,
          CHROME,
        );
        expect(saved(prisma as never).userAgent).toBe('Chrome, Windows');
      } finally {
        delete process.env.TWO_FACTOR_ENCRYPTION_KEY;
      }
    });

    it('saves it for a sign-in with Google', async () => {
      const prisma = {
        oAuthAccount: { findUnique: vi.fn().mockResolvedValue({ user: { id: 'u-google', email: 'alex@example.com' } }) },
        session: { create: vi.fn().mockResolvedValue({ id: 's-1' }) },
      };
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({ getPayload: () => ({ sub: 'sub-1', email: 'alex@example.com', email_verified: true }) }),
      };
      await service.googleAuth({ credential: 'valid-token' }, response as never, CHROME);
      expect(saved(prisma).userAgent).toBe('Chrome, Windows');
    });
  });

  // V2-09: step-up ("sudo") mode
  describe('sudo step-up', () => {
    async function makeSudoPrisma(oauthAccounts: unknown[] = []) {
      const passwordHash = await argon2.hash('sudo-password-1');
      return {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'u-sudo',
            email: 'sudo@example.com',
            passwordHash,
            totpEnabledAt: null,
            totpSecretEnc: null,
            totpLastCounter: 0,
            oauthAccounts,
          }),
          update: vi.fn().mockResolvedValue({}),
        },
        session: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        $transaction: vi.fn().mockImplementation((ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
      };
    }

    it('stamps the session sudoVerifiedAt after a correct password', async () => {
      const prisma = await makeSudoPrisma();
      const service = new AuthService(prisma as never);
      const res = await service.verifySudo('u-sudo', 'session-token', { password: 'sudo-password-1' });
      expect(res.data.sudoVerifiedAt).toBeTruthy();
      expect(new Date(res.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
      expect(prisma.session.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { sudoVerifiedAt: expect.any(Date) } }),
      );
    });

    it('rejects a wrong password and does not stamp the session', async () => {
      const prisma = await makeSudoPrisma();
      const service = new AuthService(prisma as never);
      await expect(service.verifySudo('u-sudo', 'session-token', { password: 'wrong-password' }))
        .rejects.toThrow(UnauthorizedException);
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('rejects a Google credential bound to a different account', async () => {
      const prisma = await makeSudoPrisma([{ provider: 'google', providerUserId: 'sub-mine' }]);
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => ({ sub: 'sub-other', email_verified: true }),
        }),
      };
      await expect(service.verifySudo('u-sudo', 'session-token', { credential: 'google-token' }))
        .rejects.toThrow(UnauthorizedException);
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('accepts a Google credential bound to this account', async () => {
      const prisma = await makeSudoPrisma([{ provider: 'google', providerUserId: 'sub-mine' }]);
      const service = new AuthService(prisma as never);
      (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient = {
        verifyIdToken: vi.fn().mockResolvedValue({
          getPayload: () => ({ sub: 'sub-mine', email_verified: true }),
        }),
      };
      const res = await service.verifySudo('u-sudo', 'session-token', { credential: 'google-token' });
      expect(res.success).toBe(true);
      expect(prisma.session.updateMany).toHaveBeenCalledTimes(1);
    });
  });
});