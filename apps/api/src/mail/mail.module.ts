import { Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { OutboundMailDispatcher } from './outbound-mail.dispatcher';

@Module({
  providers: [MailService, OutboundMailDispatcher],
  exports: [MailService],
})
export class MailModule {}
