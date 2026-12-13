import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { SudoGuard } from '../common/guards/sudo.guard';
import { UsersService } from './users.service';
import { UpdateUserDto } from './dto/update-user.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';
import { CSRF_COOKIE, HOST_CSRF_COOKIE, HOST_SESSION_COOKIE, SESSION_COOKIE, readSessionCookie } from '../common/cookies';

function sessionToken(request: Request): string | undefined {
  return readSessionCookie(request);
}

@Controller('users/me')
@UseGuards(SessionAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  getMe(@CurrentUser() user: AuthenticatedRequest['user']) {
    return this.usersService.getById(user.id).then((data) => ({ success: true, data }));
  }

  @Patch()
  @UseGuards(CsrfGuard)
  update(@CurrentUser() user: AuthenticatedRequest['user'], @Body() dto: UpdateUserDto) {
    return this.usersService.update(user.id, dto).then((data) => ({ success: true, data }));
  }

  @Get('export')
  async exportData(@CurrentUser() user: AuthenticatedRequest['user']) {
    return { success: true, data: await this.usersService.exportData(user.id) };
  }

  @Delete()
  @UseGuards(CsrfGuard, SudoGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async deleteAccount(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.usersService.deleteAccount(user.id, dto, Boolean(user.sudoFresh));
    for (const name of [SESSION_COOKIE, HOST_SESSION_COOKIE]) {
      response.clearCookie(name, { httpOnly: true, path: '/' });
    }
    for (const name of [CSRF_COOKIE, HOST_CSRF_COOKIE]) {
      response.clearCookie(name, { httpOnly: false, path: '/' });
    }
    return { success: true, data: null };
  }

  @Get('sessions')
  async sessions(@CurrentUser() user: AuthenticatedRequest['user'], @Req() request: Request) {
    return { success: true, data: await this.usersService.listSessions(user.id, sessionToken(request)) };
  }

  @Delete('sessions')
  @UseGuards(CsrfGuard)
  async revokeOtherSessions(@CurrentUser() user: AuthenticatedRequest['user'], @Req() request: Request) {
    const token = sessionToken(request);
    if (!token) return { success: true, data: null };
    await this.usersService.revokeOtherSessions(user.id, token);
    return { success: true, data: null };
  }

  @Delete('sessions/:id')
  @UseGuards(CsrfGuard)
  async revokeSession(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Param('id') id: string,
  ) {
    await this.usersService.revokeSession(user.id, id);
    return { success: true, data: null };
  }

  @Post('password')
  @UseGuards(CsrfGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async changePassword(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
  ) {
    return this.usersService.changePassword(user.id, dto, sessionToken(request));
  }
}
