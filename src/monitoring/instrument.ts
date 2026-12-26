import * as dotenv from 'dotenv';
import * as Sentry from '@sentry/nestjs';
import { buildSentryInitOptions } from './sentry.config';

function loadEnvFiles(): void {
  const inherited = { ...process.env };
  dotenv.config({ path: '.env', quiet: true });
  dotenv.config({
    path: `.env.${process.env.NODE_ENV ?? 'development'}`,
    quiet: true,
    override: true,
  });
  for (const [key, value] of Object.entries(inherited)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFiles();

const options = buildSentryInitOptions();
if (options && !Sentry.getClient()) {
  Sentry.init(options);
}
