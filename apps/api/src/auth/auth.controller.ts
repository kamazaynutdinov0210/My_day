import { Body, Controller, Get, Headers, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { GoogleAuthDto } from './dto/google-auth.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { TotpLoginDto } from './dto/totp-login.dto';
import { TotpCodeDto } from './dto/totp-code.dto';
import { TotpDisableDto } from './dto/totp-disable.dto';
import { SudoDto } from './dto/sudo.dto';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { SudoGuard } from '../common/guards/sudo.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { readSessionCookie } from '../common/cookies';
import {
  ACCOUNT_THROTTLER_LIMIT,
  ACCOUNT_THROTTLER_NAME,
  ACCOUNT_THROTTLER_TTL_MS,
} from '../common/guards/app-throttler.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.authService.register(dto, response, acceptLanguage);
  }

  @Post('login')
  @Throttle({
    default: { limit: 10, ttl: 60_000 },
    // Per-account cap across all IPs (in addition to per-IP:email above).
    [ACCOUNT_THROTTLER_NAME]: { limit: ACCOUNT_THROTTLER_LIMIT, ttl: ACCOUNT_THROTTLER_TTL_MS },
  })
  login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.login(dto, response, userAgent);
  }

  /** Second step for 2FA-enabled accounts (V2-05); no session exists yet. */
  @Post('login/totp')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  loginTotp(
    @Body() dto: TotpLoginDto,
    @Res({ passthrough: true }) response: Response,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.loginTotp(dto, response, userAgent);
  }

  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  google(
    @Body() dto: GoogleAuthDto,
    @Res({ passthrough: true }) response: Response,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.authService.googleAuth(dto, response, userAgent);
  }

  @Post('forgot-password')
  @Throttle({
    default: { limit: 5, ttl: 60_000 },
    [ACCOUNT_THROTTLER_NAME]: { limit: ACCOUNT_THROTTLER_LIMIT, ttl: ACCOUNT_THROTTLER_TTL_MS },
  })
  forgotPassword(@Body() dto: ForgotPasswordDto, @Headers('accept-language') acceptLanguage?: string) {
    return this.authService.forgotPassword(dto, acceptLanguage);
  }

  @Get('verify-reset-token')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verifyResetToken(@Query('token') token: string) {
    return this.authService.verifyResetToken(token);
  }

  @Post('reset-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Get('verify-email')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token);
  }

  @Post('resend-verification')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(SessionAuthGuard, CsrfGuard)
  resendVerification(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Headers('accept-language') acceptLanguage?: string,
  ) {
    return this.authService.resendEmailVerification(user.id, acceptLanguage);
  }

  @Get('2fa/status')
  @UseGuards(SessionAuthGuard)
  totpStatus(@CurrentUser() user: AuthenticatedRequest['user']) {
    return this.authService.totpStatus(user.id);
  }

  /** Step-up verification (V2-09): stamps the session sudo-fresh for 10 min. */
  @Post('sudo')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseGuards(SessionAuthGuard, CsrfGuard)
  sudo(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Body() dto: SudoDto,
    @Req() request: Request,
  ) {
    return this.authService.verifySudo(user.id, readSessionCookie(request) ?? '', dto);
  }

  @Post('2fa/setup')
  @UseGuards(SessionAuthGuard, CsrfGuard, SudoGuard)
  setupTotp(@CurrentUser() user: AuthenticatedRequest['user']) {
    return this.authService.setupTotp(user.id);
  }

  @Post('2fa/confirm')
  @UseGuards(SessionAuthGuard, CsrfGuard)
  confirmTotp(@CurrentUser() user: AuthenticatedRequest['user'], @Body() dto: TotpCodeDto) {
    return this.authService.confirmTotp(user.id, dto);
  }

  @Post('2fa/disable')
  @UseGuards(SessionAuthGuard, CsrfGuard, SudoGuard)
  disableTotp(@CurrentUser() user: AuthenticatedRequest['user'], @Body() dto: TotpDisableDto) {
    return this.authService.disableTotp(user.id, dto, Boolean(user.sudoFresh));
  }

  @Post('logout')
  @UseGuards(CsrfGuard)
  logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    return this.authService.logout(readSessionCookie(request), response);
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(@CurrentUser() user: AuthenticatedRequest['user']) {
    return { success: true, data: await this.authService.getPublicUser(user.id) };
  }
}
