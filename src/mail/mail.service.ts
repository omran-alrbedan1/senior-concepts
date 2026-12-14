import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface PasswordResetMailPayload {
  to: string;
  resetToken: string;
  expiresInMinutes: number;
}

export interface EmailVerificationMailPayload {
  to: string;
  verifyUrl: string;
  expiresInMinutes: number;
}

interface MailConfig {
  smtp: {
    host?: string;
    port: number;
    secure: boolean;
    auth?: { user: string; pass?: string };
  };
  from: string;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter?: Transporter;
  private readonly from: string;
  private readonly appUrl: string;

  constructor(private readonly configService: ConfigService) {
    const mail = this.configService.getOrThrow<MailConfig>('mail');
    this.from = mail.from;
    this.appUrl = this.configService.getOrThrow<string>('app.url');

    if (mail.smtp.host) {
      this.transporter = nodemailer.createTransport({
        host: mail.smtp.host,
        port: mail.smtp.port,
        secure: mail.smtp.secure,
        auth: mail.smtp.auth,
      });
      this.logger.log(`SMTP transport configured for ${mail.smtp.host}:${mail.smtp.port}`);
    } else {
      this.logger.warn('SMTP_HOST not set; emails will be logged instead of sent');
    }
  }

  async sendPasswordReset(payload: PasswordResetMailPayload): Promise<void> {
    const resetUrl = `${this.appUrl}/reset-password?token=${encodeURIComponent(payload.resetToken)}`;
    await this.send(
      payload.to,
      'Password reset request',
      `You requested a password reset. Use this link within ${payload.expiresInMinutes} minutes:\n\n${resetUrl}\n\nIf you did not request this, ignore this email.`,
    );
  }

  async sendEmailVerification(payload: EmailVerificationMailPayload): Promise<void> {
    await this.send(
      payload.to,
      'Verify your email address',
      `Verify your email address within ${payload.expiresInMinutes} minutes:\n\n${payload.verifyUrl}\n\nIf you did not create an account, ignore this email.`,
    );
  }

  private async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.transporter) {
      this.logger.log(`[mail:stub] "${subject}" -> ${this.maskEmail(to)}`);
      return;
    }
    await this.transporter.sendMail({ from: this.from, to, subject, text });
  }

  private maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!domain) return '***';
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }
}
