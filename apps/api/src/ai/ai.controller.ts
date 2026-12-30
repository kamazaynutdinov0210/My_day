import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { AiService } from './ai.service';
import { ChatDto } from './dto/chat.dto';
import { ConfirmActionDto } from './dto/confirm-action.dto';
import { SummarizeDto } from './dto/summarize.dto';
import { TestConnectionDto } from './dto/test-connection.dto';
import type { AIConfirmActionRequest } from '@my-day/types';

@Controller('ai')
@UseGuards(SessionAuthGuard, CsrfGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  /** Non-secret provider status (never returns the API key). */
  @Get('config')
  config() {
    return { success: true, data: this.ai.getConfig() };
  }

  @Post('test-connection')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async testConnection(@Body() _body: TestConnectionDto) {
    return { success: true, data: await this.ai.testConnection() };
  }

  @Post('chat')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async chat(@CurrentUser() user: AuthenticatedRequest['user'], @Body() body: ChatDto) {
    return { success: true, data: await this.ai.chat(user.id, body) };
  }

  @Post('actions/confirm')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async confirm(@CurrentUser() user: AuthenticatedRequest['user'], @Body() body: ConfirmActionDto) {
    const result = await this.ai.confirm(user.id, body as unknown as AIConfirmActionRequest);
    return { success: true, data: result };
  }

  @Post('summarize')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async summarize(@CurrentUser() user: AuthenticatedRequest['user'], @Body() body: SummarizeDto) {
    return { success: true, data: await this.ai.summarize(user.id, body) };
  }
}
