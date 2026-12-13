import { Body, Controller, Get, NotImplementedException, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedRequest } from '../common/decorators/current-user.decorator';
import { CsrfGuard } from '../common/guards/csrf.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { IntegrationsService } from './integrations.service';

function integrationsEnabled(): boolean {
  return process.env.FEATURE_INTEGRATIONS === 'true';
}

@Controller('integrations')
@UseGuards(SessionAuthGuard)
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get()
  async catalog() {
    return { success: true, data: await this.integrations.catalog() };
  }

  @Get('accounts')
  async accounts(@CurrentUser() user: AuthenticatedRequest['user']) {
    return { success: true, data: await this.integrations.accounts(user.id) };
  }

  @Post(':provider/connect')
  @UseGuards(CsrfGuard)
  async connect(
    @CurrentUser() user: AuthenticatedRequest['user'],
    @Param('provider') provider: string,
    @Body() body: { authCode: string; redirectUri: string },
  ) {
    if (!integrationsEnabled()) {
      throw new NotImplementedException('Integrations are not available in this release');
    }
    return { success: true, data: await this.integrations.connect(user.id, provider, body) };
  }

  @Post(':provider/disconnect')
  @UseGuards(CsrfGuard)
  async disconnect(@CurrentUser() user: AuthenticatedRequest['user'], @Param('provider') provider: string) {
    await this.integrations.disconnect(user.id, provider);
    return { success: true, data: null };
  }
}
