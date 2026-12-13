import { Module } from '@nestjs/common';
import { PushController } from './push.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  // AuthModule provides AuthService for SessionAuthGuard/CsrfGuard.
  imports: [AuthModule],
  controllers: [PushController],
})
export class PushModule {}
