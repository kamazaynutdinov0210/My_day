import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { MetricsService } from '../common/metrics/metrics.service';

interface TransporterWithFrom {
  transporter: { sendMail(mail: Record<string, unknown>): Promise<unknown> };
  from: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    @Optional() @Inject(MetricsService) private readonly metrics?: MetricsService,
  ) {}

  /** Send, counting failures for the metrics endpoint (V2-13) before rethrowing. */
  private async send(transport: TransporterWithFrom, mail: Record<string, unknown>): Promise<void> {
    try {
      await transport.transporter.sendMail(mail);
    } catch (err) {
      this.metrics?.recordEmailFailure();
      throw err;
    }
  }

  private async getTransporter() {
    const host = process.env.SMTP_HOST;
    const port = Number(process.env.SMTP_PORT ?? 587);
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASSWORD;
    const from = process.env.EMAIL_FROM ?? 'noreply@myday.local';

    if (!host) {
      return null;
    }

    const nodemailer = await import('nodemailer');
    return {
      transporter: nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
      }),
      from,
    };
  }

  /**
   * Send one queued outbox message (V2-16). Returns true when SMTP accepted
   * it; false when SMTP is not configured (dev sink — the caller marks the
   * row SENT, preserving the previous fire-and-forget dev behaviour).
   * Throws on SMTP failure so the dispatcher can schedule a retry.
   */
  async sendOutboundEmail(mail: { to: string; subject: string; text: string; html?: string | null }): Promise<boolean> {
    const transport = await this.getTransporter();
    if (!transport) {
      this.logger.log('[MAIL DEV] Outbound email queued (SMTP not configured; address and body not logged)');
      return false;
    }
    await this.send(transport, {
      from: transport.from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      ...(mail.html ? { html: mail.html } : {}),
    });
    return true;
  }
}