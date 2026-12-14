import { registerAs } from '@nestjs/config';

export default registerAs('mail', () => ({
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth:
      process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
  },
  from: process.env.MAIL_FROM ?? 'noreply@example.com',
}));
