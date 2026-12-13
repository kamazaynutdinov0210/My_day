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
      this.logger.log(`[MAIL DEV] Outbound email queued for ${mail.to} (SMTP not configured; body not logged)`);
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

  async sendEmailVerification(email: string, verifyUrl: string) {
    const transport = await this.getTransporter();
    if (!transport) {
      this.logger.log(`[MAIL DEV] Email verification queued for ${email} (SMTP not configured; link not logged)`);
      return;
    }
    await this.send(transport, {
      from: transport.from,
      to: email,
      subject: 'Verify your My Day email',
      text: `Verify your email by opening this link: ${verifyUrl}`,
      html: `<p>Verify your email:</p><p><a href="${verifyUrl}">Verify email</a></p>`,
    });
  }

  async sendPasswordReset(email: string, resetUrl: string) {
    const transport = await this.getTransporter();
    if (!transport) {
      // Development fallback: never log the tokenized URL.
      this.logger.log(`[MAIL DEV] Password reset email queued for ${email} (SMTP not configured; link not logged)`);
      return;
    }
    await this.send(transport, {
      from: transport.from,
      to: email,
      subject: 'Reset your My Day password',
      text: `You requested a password reset. Open this link to set a new password: ${resetUrl}\n\nThis link expires in 1 hour and can be used only once.`,
      html: `<p>You requested a password reset.</p><p><a href="${resetUrl}">Set a new password</a></p><p>This link expires in 1 hour and can be used only once.</p>`,
    });
  }

  async sendReminderEmail(email: string, title: string, remindAt: Date, userTimezone: string) {
    const transport = await this.getTransporter();
    if (!transport) {
      this.logger.log(`[MAIL DEV] Reminder email queued for ${email} (SMTP not configured)`);
      return;
    }
    const formattedTime = remindAt.toLocaleString('en-US', {
      timeZone: userTimezone,
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    await this.send(transport, {
      from: transport.from,
      to: email,
      subject: `Reminder: ${title}`,
      text: `Reminder: ${title}\nScheduled for: ${formattedTime} (${userTimezone})`,
      html: `<p>Reminder: <strong>${title}</strong></p><p>Scheduled for: ${formattedTime} (${userTimezone})</p>`,
    });
  }
}