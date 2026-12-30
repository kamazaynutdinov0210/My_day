import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_USER_SELECT } from '../users/public-user';
import { CSRF_COOKIE, SESSION_COOKIE, csrfCookieName, sessionCookieName } from '../common/cookies';
import * as argon2 from 'argon2';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import type { GoogleAuthDto } from './dto/google-auth.dto';
import type { ForgotPasswordDto } from './dto/forgot-password.dto';
import type { ResetPasswordDto } from './dto/reset-password.dto';
import type { TotpLoginDto } from './dto/totp-login.dto';
import type { TotpCodeDto } from './dto/totp-code.dto';
import type { TotpDisableDto } from './dto/totp-disable.dto';
import type { SudoDto } from './dto/sudo.dto';
import { SUDO_FRESH_MS, isSudoFresh } from '../common/sudo';
import { mailText } from '../mail/mail-text';
import { deviceName } from './device-name';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCode,
  generateTotpSecret,
  hashBackupCode,
  legacyHashCode,
  normalizeCode,
  otpauthUri,
  verifyTotp,
} from './totp';
import { OAuth2Client } from 'google-auth-library';

const DEFAULT_SESSION_DAYS = 30;
const DEFAULT_TIMEZONE = 'Asia/Tashkent';
const TOTP_CHALLENGE_TTL_MS = 10 * 60_000;
const TOTP_CHALLENGE_MAX_ATTEMPTS = 5;
const BACKUP_CODE_COUNT = 8;
// Dummy Argon2id hash used to keep timing uniform for unknown accounts.
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** Why Google refused a sign-in, as far as it may be logged: the rest of its messages is the token or what is in it. */
const GOOGLE_REFUSALS = [
  'Failed to retrieve verification certificates',
  'Invalid token signature',
  'Token used too early',
  'Token used too late',
  'Wrong recipient',
];

type UserWithTotp = {
  id: string;
  passwordHash: string;
  totpSecretEnc: string | null;
  totpEnabledAt: Date | null;
  totpLastCounter: number;
  [key: string]: unknown;
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly googleClient: OAuth2Client | null = null;

  constructor(private readonly prisma: PrismaService) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (clientId) {
      this.googleClient = new OAuth2Client(clientId);
    }
  }

  async register(dto: RegisterDto, response: Response, acceptLanguage?: string) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    // No account enumeration (closes §4 item 2) — for real this time: BOTH
    // branches return the identical 201 body, and neither issues a session.
    // A fresh signup only becomes reachable by confirming the email link
    // (then signing in); a duplicate signup sends nothing (sending an
    // "attempt" email to the owner would be a mail-bombing vector). The
    // dummy Argon2 keeps response timing indistinguishable too.
    const neutral: { success: true; data: { message: string } } = {
      success: true,
      data: { message: 'If this email can be registered, a verification link is on its way.' },
    };
    if (existing) {
      await argon2.verify(DUMMY_PASSWORD_HASH, dto.password).catch(() => false);
      return neutral;
    }

    const passwordHash = await argon2.hash(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: dto.name.trim(),
        timezone: dto.timezone?.trim() || DEFAULT_TIMEZONE,
      },
      select: PUBLIC_USER_SELECT,
    });

    await this.requestEmailVerification(user.id, user.email, acceptLanguage);
    void response;
    return neutral;
  }

  async login(dto: LoginDto, response: Response, userAgent?: string) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Dummy verification to avoid timing-based account enumeration.
      await argon2.verify(DUMMY_PASSWORD_HASH, dto.password).catch(() => false);
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const challenge = await this.secondFactorGate(user as UserWithTotp);
    if (challenge) return { success: true, data: challenge };

    await this.issueSession(user.id, response, userAgent);
    return { success: true, data: { user: this.toPublicUser(user) } };
  }

  /** Second step of login for 2FA-enabled users (V2-05). */
  async loginTotp(dto: TotpLoginDto, response: Response, userAgent?: string) {
    const challenge = await this.prisma.totpLoginChallenge.findUnique({
      where: { id: dto.challengeId },
      include: { user: true },
    });
    const tokenMatches =
      challenge &&
      timingSafeStringEqual(this.hashToken(dto.challengeToken), challenge.tokenHash);
    if (
      !challenge ||
      !tokenMatches ||
      challenge.usedAt ||
      challenge.expiresAt <= new Date() ||
      challenge.attempts >= TOTP_CHALLENGE_MAX_ATTEMPTS
    ) {
      throw new UnauthorizedException('Verification challenge is invalid or expired');
    }

    const user = challenge.user as unknown as UserWithTotp;
    const verified = await this.verifySecondFactor(user, dto.code);
    if (!verified) {
      await this.prisma.totpLoginChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      throw new UnauthorizedException('Invalid verification code');
    }

    // Atomic consumption (F-T3): claim the challenge, redeem the backup
    // code, or advance the TOTP counter with conditional updates inside one
    // transaction. Two parallel requests with the same code+challenge can
    // no longer both pass the checks above — exactly one claim wins and
    // the loser aborts (rolling back its own partial writes).
    await this.prisma.$transaction(async (tx) => {
      const challengeClaim = await tx.totpLoginChallenge.updateMany({
        where: { id: challenge.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (challengeClaim.count !== 1) {
        throw new UnauthorizedException('Verification challenge is invalid or expired');
      }
      if (verified.type === 'totp') {
        const advanced = await tx.user.updateMany({
          where: { id: user.id, totpLastCounter: user.totpLastCounter },
          data: { totpLastCounter: verified.counter },
        });
        if (advanced.count !== 1) {
          throw new UnauthorizedException('Invalid verification code');
        }
      } else {
        const redeemed = await tx.totpBackupCode.updateMany({
          where: { id: verified.backupId, usedAt: null },
          data: { usedAt: new Date() },
        });
        if (redeemed.count !== 1) {
          throw new UnauthorizedException('Invalid verification code');
        }
      }
    });

    await this.issueSession(user.id, response, userAgent);
    return { success: true, data: { user: this.toPublicUser(user) } };
  }

  async googleAuth(dto: GoogleAuthDto, response: Response, userAgent?: string) {
    if (!this.googleClient) {
      throw new ServiceUnavailableException('Google sign-in is not configured');
    }

    let payload: { sub: string; email: string; email_verified: boolean; name?: string; picture?: string };
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: dto.credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      const googlePayload = ticket.getPayload();
      if (!googlePayload) {
        throw new UnauthorizedException('Invalid Google credential');
      }
      payload = {
        sub: googlePayload.sub,
        email: googlePayload.email!,
        email_verified: googlePayload.email_verified ?? false,
        name: googlePayload.name,
        picture: googlePayload.picture,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      const reason = GOOGLE_REFUSALS.find((start) => message.startsWith(start)) ?? 'other reason';
      this.logger.warn(`Google ID token verification failed: ${reason}`);
      throw new UnauthorizedException('Invalid or expired Google credential');
    }

    const email = payload.email.trim().toLowerCase();
    const googleSub = payload.sub;
    const name = payload.name?.trim();
    const avatarUrl = payload.picture;

    if (!payload.email_verified) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    // Check if OAuth account exists
    const oauthAccount = await this.prisma.oAuthAccount.findUnique({
      where: {
        provider_providerUserId: {
          provider: 'google',
          providerUserId: googleSub,
        },
      },
      include: { user: true },
    });

    let user = oauthAccount?.user;

    if (!user) {
      // No automatic linking to an existing password account (V2 invariant):
      // the user must sign in with their password first. Linking is not
      // offered implicitly by a Google credential alone, even when Google
      // reports the email as verified.
      const existingUser = await this.prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        throw new ConflictException(
          'An account with this email already exists. Sign in with your password instead.',
        );
      }

      // Create new user with unguessable random Argon2 hash (so standard password login requires password reset)
      const dummyPassword = randomBytes(32).toString('hex');
      const dummyHash = await argon2.hash(dummyPassword);

      user = await this.prisma.user.create({
        data: {
          email,
          passwordHash: dummyHash,
          name: name || email.split('@')[0] || 'Google User',
          avatarUrl: avatarUrl || null,
          timezone: DEFAULT_TIMEZONE,
          emailVerified: true, // Google verified the email
          oauthAccounts: {
            create: {
              provider: 'google',
              providerUserId: googleSub,
              email,
            },
          },
        },
      });
    }

    const challenge = await this.secondFactorGate(user as UserWithTotp);
    if (challenge) return { success: true, data: challenge };

    await this.issueSession(user.id, response, userAgent);
    return { success: true, data: { user: this.toPublicUser(user) } };
  }

  async forgotPassword(dto: ForgotPasswordDto, acceptLanguage?: string) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user) {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = this.hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      // Token and its email are committed together (V2-16 outbox): a crash
      // after this point can no longer lose the reset message. The token
      // travels in the URL fragment so it never reaches server/proxy logs.
      const resetUrl = `${this.appUrl()}/reset-password#token=${rawToken}`;
      await this.prisma.$transaction([
        this.prisma.passwordResetToken.create({
          data: { userId: user.id, tokenHash, expiresAt },
        }),
        this.prisma.outboundEmail.create({
          data: { userId: user.id, toEmail: email, ...mailText('reset', resetUrl, acceptLanguage) },
        }),
      ]);
      if (process.env.NODE_ENV !== 'production') {
        this.logger.log('[PASSWORD RESET] Recovery email queued (address and token not logged)');
      }
    } else {
      // Dummy verification so unknown emails take the same time path (§4).
      await argon2.verify(DUMMY_PASSWORD_HASH, dto.email).catch(() => false);
    }

    return {
      success: true,
      data: { message: 'If that email is registered in our system, a password reset link has been sent.' },
    };
  }

  async verifyResetToken(token: string) {
    if (!token || typeof token !== 'string') {
      return { success: true, data: { valid: false } };
    }

    const tokenHash = this.hashToken(token.trim());
    const record = await this.prisma.passwordResetToken.findFirst({
      where: {
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: { select: { email: true } } },
    });

    if (!record) {
      return { success: true, data: { valid: false } };
    }

    return {
      success: true,
      data: { valid: true, email: record.user.email },
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = this.hashToken(dto.token.trim());
    const record = await this.prisma.passwordResetToken.findFirst({
      where: {
        tokenHash,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!record) {
      throw new BadRequestException('Password reset token is invalid, expired, or already used');
    }

    const newPasswordHash = await argon2.hash(dto.password);

    // Atomic password update + token invalidate + session revocation
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash: newPasswordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      this.prisma.session.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    return {
      success: true,
      data: { message: 'Your password has been successfully updated. Please log in with your new password.' },
    };
  }

  async verifyEmail(token: string) {
    if (!token || typeof token !== 'string') {
      throw new BadRequestException('Verification token is required');
    }
    const tokenHash = this.hashToken(token.trim());
    const record = await this.prisma.emailVerificationToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!record) {
      throw new BadRequestException('Email verification token is invalid or expired');
    }

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: record.userId }, data: { emailVerified: true } }),
      this.prisma.emailVerificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    ]);

    return { success: true, data: { message: 'Email verified successfully' } };
  }

  async requestEmailVerification(userId: string, email: string, acceptLanguage?: string) {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const verifyUrl = `${this.appUrl()}/verify-email#token=${rawToken}`;
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.create({
        data: { userId, tokenHash, expiresAt },
      }),
      this.prisma.outboundEmail.create({
        data: { userId, toEmail: email, ...mailText('verify', verifyUrl, acceptLanguage) },
      }),
    ]);
    if (process.env.NODE_ENV !== 'production') {
      this.logger.log('[EMAIL VERIFICATION] Verification email queued (address and token not logged)');
    }
  }

  async resendEmailVerification(userId: string, acceptLanguage?: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.emailVerified) throw new ConflictException('Email is already verified');
    await this.requestEmailVerification(user.id, user.email, acceptLanguage);
    return { success: true, data: { message: 'Verification email sent' } };
  }

  // ── Two-factor (V2-05) ───────────────────────────────────────────────────

  async totpStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { totpEnabledAt: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return { success: true, data: { enabled: Boolean(user.totpEnabledAt) } };
  }

  async setupTotp(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.totpEnabledAt) throw new ConflictException('Two-factor authentication is already enabled');

    const secret = generateTotpSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { totpSecretEnc: encryptTotpSecret(secret, this.totpKey()), totpLastCounter: 0 },
    });
    return {
      success: true,
      data: { secret, otpauthUri: otpauthUri(secret, user.email) },
    };
  }

  async confirmTotp(userId: string, dto: TotpCodeDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.totpEnabledAt) throw new ConflictException('Two-factor authentication is already enabled');
    if (!user.totpSecretEnc) throw new BadRequestException('Start two-factor setup first');

    const secret = decryptTotpSecret(user.totpSecretEnc, this.totpKey());
    const counter = verifyTotp(secret, dto.code, { lastAcceptedCounter: user.totpLastCounter });
    if (counter === null) throw new UnauthorizedException('Invalid verification code');

    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => generateBackupCode());
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { totpEnabledAt: new Date(), totpLastCounter: counter },
      }),
      this.prisma.totpBackupCode.deleteMany({ where: { userId } }),
      this.prisma.totpBackupCode.createMany({
        // F-T1: HMAC-SHA-256 under the server key (see hashBackupCode).
        data: backupCodes.map((code) => ({ userId, codeHash: hashBackupCode(normalizeCode(code), this.totpKey()) })),
      }),
    ]);

    // Plaintext backup codes are returned exactly once, here.
    return { success: true, data: { enabled: true, backupCodes } };
  }

  async disableTotp(userId: string, dto: TotpDisableDto, sudoFresh = false) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { oauthAccounts: { select: { id: true } } },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.totpEnabledAt) throw new BadRequestException('Two-factor authentication is not enabled');

    if (!sudoFresh) {
      // Password accounts must re-authenticate to turn 2FA off (step-up, V2-09).
      // Google-only accounts have no usable password, so the code alone counts.
      if (user.oauthAccounts.length === 0) {
        const ok = dto.password
          ? await argon2.verify(user.passwordHash, dto.password).catch(() => false)
          : false;
        if (!ok) throw new UnauthorizedException('Password is incorrect');
      }

      const verified = await this.verifySecondFactor(user as unknown as UserWithTotp, dto.code);
      if (!verified) throw new UnauthorizedException('Invalid verification code');
      if (verified.type === 'totp') {
        await this.prisma.user.update({ where: { id: user.id }, data: { totpLastCounter: verified.counter } });
      }
    }
    // With a fresh sudo (POST /auth/sudo within 10 min) the step-up already
    // happened, so neither password nor a second code is consumed here.

    const ops: unknown[] = [
      this.prisma.user.update({
        where: { id: userId },
        data: { totpSecretEnc: null, totpEnabledAt: null, totpLastCounter: 0 },
      }),
      this.prisma.totpBackupCode.deleteMany({ where: { userId } }),
      this.prisma.totpLoginChallenge.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: new Date() },
      }),
    ];
    await this.prisma.$transaction(ops as never);

    return { success: true, data: { enabled: false } };
  }

  async logout(sessionToken: string | undefined, response: Response) {
    if (sessionToken) {
      await this.prisma.session.updateMany({
        where: { tokenHash: this.hashToken(sessionToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    this.clearCookies(response);
    return { success: true, data: null };
  }

  async getPublicUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: PUBLIC_USER_SELECT });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async validateSession(sessionToken: string) {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: this.hashToken(sessionToken) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;

    return {
      id: session.user.id,
      email: session.user.email,
      timezone: session.user.timezone,
      sudoVerifiedAt: session.sudoVerifiedAt,
      sudoFresh: isSudoFresh(session.sudoVerifiedAt),
    };
  }

  /**
   * Step-up verification (V2-09): prove possession of one factor (password,
   * TOTP/backup code, or a fresh Google credential bound to this account)
   * and stamp the current session as sudo-fresh for 10 minutes.
   */
  async verifySudo(userId: string, sessionToken: string, dto: SudoDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { oauthAccounts: { select: { provider: true, providerUserId: true } } },
    });
    if (!user) throw new NotFoundException('User not found');

    let verified = false;
    let totpCounter: number | null = null;

    if (dto.password) {
      verified = await argon2.verify(user.passwordHash, dto.password).catch(() => false);
    }
    if (!verified && dto.code && user.totpEnabledAt && user.totpSecretEnc) {
      const result = await this.verifySecondFactor(user as unknown as UserWithTotp, dto.code);
      if (result) {
        verified = true;
        if (result.type === 'totp') totpCounter = result.counter;
      }
    }
    if (!verified && dto.credential) {
      verified = await this.verifyGoogleCredentialForUser(user, dto.credential);
    }
    if (!verified) throw new UnauthorizedException('Re-authentication failed');

    const now = new Date();
    const ops: unknown[] = [
      this.prisma.session.updateMany({
        where: {
          tokenHash: this.hashToken(sessionToken),
          userId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { sudoVerifiedAt: now },
      }),
    ];
    if (totpCounter !== null) {
      ops.push(this.prisma.user.update({ where: { id: userId }, data: { totpLastCounter: totpCounter } }));
    }
    const results = (await this.prisma.$transaction(ops as never)) as unknown as { count: number }[];
    if (!results[0] || results[0].count === 0) {
      throw new UnauthorizedException('Invalid or expired session');
    }

    return {
      success: true,
      data: {
        sudoVerifiedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + SUDO_FRESH_MS).toISOString(),
      },
    };
  }

  /** Fresh Google ID token whose `sub` matches this user's linked Google account. */
  private async verifyGoogleCredentialForUser(
    user: { oauthAccounts: { provider: string; providerUserId: string }[] },
    credential: string,
  ): Promise<boolean> {
    if (!this.googleClient) return false;
    const googleAccount = user.oauthAccounts.find((a) => a.provider === 'google');
    if (!googleAccount) return false;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      const payload = ticket.getPayload();
      return Boolean(payload && payload.email_verified && payload.sub === googleAccount.providerUserId);
    } catch {
      return false;
    }
  }

  async validateCsrf(sessionToken: string, csrfToken: string) {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: this.hashToken(sessionToken) },
      select: { expiresAt: true, revokedAt: true },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return false;

    const expected = Buffer.from(this.csrfFor(sessionToken));
    const actual = Buffer.from(csrfToken);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  // ── internals ────────────────────────────────────────────────────────────

  private appUrl(): string {
    return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  }

  /** Strip every credential field before a user record leaves the service. */
  private toPublicUser<T extends Record<string, unknown>>(user: T): Omit<T, 'passwordHash' | 'totpSecretEnc' | 'totpEnabledAt' | 'totpLastCounter'> {
    const { passwordHash: _passwordHash, totpSecretEnc: _totpSecretEnc, totpEnabledAt: _totpEnabledAt, totpLastCounter: _totpLastCounter, ...publicUser } = user;
    return publicUser;
  }

  private async secondFactorGate(user: UserWithTotp) {
    if (!user.totpEnabledAt || !user.totpSecretEnc) return null;
    const challengeToken = randomBytes(32).toString('hex');
    const challenge = await this.prisma.totpLoginChallenge.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(challengeToken),
        expiresAt: new Date(Date.now() + TOTP_CHALLENGE_TTL_MS),
      },
    });
    return { requiresTotp: true as const, challengeId: challenge.id, challengeToken };
  }

  private async verifySecondFactor(
    user: UserWithTotp,
    code: string,
  ): Promise<{ type: 'totp'; counter: number } | { type: 'backup'; backupId: string } | null> {
    if (user.totpSecretEnc) {
      const secret = decryptTotpSecret(user.totpSecretEnc, this.totpKey());
      const counter = verifyTotp(secret, code, { lastAcceptedCounter: user.totpLastCounter });
      if (counter !== null) return { type: 'totp', counter };
    }
    const normalized = normalizeCode(code);
    const backup = await this.prisma.totpBackupCode.findFirst({
      where: {
        userId: user.id,
        usedAt: null,
        // F-T1: new codes are keyed HMACs; the legacy unsalted hash is
        // accepted once so codes issued before the upgrade still redeem
        // (and are then marked used — see loginTotp's atomic claim).
        OR: [
          { codeHash: hashBackupCode(normalized, this.totpKey()) },
          { codeHash: legacyHashCode(normalized) },
        ],
      },
      select: { id: true },
    });
    return backup ? { type: 'backup', backupId: backup.id } : null;
  }

  private totpKey(): string {
    const key = process.env.TWO_FACTOR_ENCRYPTION_KEY;
    if (!key) {
      throw new ServiceUnavailableException('Two-factor authentication is not configured on this deployment');
    }
    // F-T2 defense-in-depth (the Joi schema also enforces this at startup):
    // a short passphrase must never protect TOTP secrets/backup-code HMACs.
    if (key.length < 32) {
      throw new ServiceUnavailableException(
        'Two-factor authentication is misconfigured on this deployment (TWO_FACTOR_ENCRYPTION_KEY must be at least 32 characters)',
      );
    }
    return key;
  }

  private async issueSession(userId: string, response: Response, userAgent: string | undefined) {
    const sessionToken = randomBytes(32).toString('base64url');
    const csrfToken = this.csrfFor(sessionToken);
    const expiresAt = new Date(Date.now() + DEFAULT_SESSION_DAYS * 86_400_000);

    await this.prisma.session.create({
      data: {
        userId,
        tokenHash: this.hashToken(sessionToken),
        expiresAt,
        userAgent: deviceName(userAgent),
      },
    });

    const secure = this.cookieSecure();
    response.cookie(sessionCookieName(secure), sessionToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: '/',
      expires: expiresAt,
    });
    response.cookie(csrfCookieName(secure), csrfToken, {
      httpOnly: false,
      secure,
      sameSite: 'strict',
      path: '/',
      expires: expiresAt,
    });
  }

  private clearCookies(response: Response) {
    const secure = this.cookieSecure();
    // Clear both name variants so a mode flip cannot strand a cookie.
    for (const name of [SESSION_COOKIE, '__Host-my_day_session']) {
      response.clearCookie(name, { httpOnly: true, secure, sameSite: 'strict', path: '/' });
    }
    for (const name of [CSRF_COOKIE, '__Host-my_day_csrf']) {
      response.clearCookie(name, { httpOnly: false, secure, sameSite: 'strict', path: '/' });
    }
  }

  /** COOKIE_SECURE overrides the default (Secure only in production). */
  private cookieSecure(): boolean {
    const raw = process.env.COOKIE_SECURE;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return process.env.NODE_ENV === 'production';
  }

  // Stateless double-submit token: HMAC of the session token, keyed by CSRF_SECRET.
  private csrfFor(sessionToken: string) {
    const secret = process.env.CSRF_SECRET;
    if (!secret) {
      if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'development') {
        throw new Error('CSRF_SECRET environment variable is required');
      }
      // Test-only fallback
      return createHmac('sha256', 'test-csrf-secret')
        .update(sessionToken)
        .digest('base64url');
    }
    return createHmac('sha256', secret).update(sessionToken).digest('base64url');
  }

  private hashToken(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
