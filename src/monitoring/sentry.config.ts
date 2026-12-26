import * as Sentry from '@sentry/nestjs';
import { nodeProfilingIntegration } from '@sentry/profiling-node';
import { sanitizeBreadcrumb, sanitizeEvent, sanitizeSpan } from './privacy';

export interface SentryEnvironment {
  enabled: boolean;
  dsn: string;
  environment: string;
  release: string;
  tracesSampleRate: number;
  profilesSampleRate: number;
  profileLifecycle: 'trace' | 'manual';
  debug: boolean;
}

function parseSampleRate(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}

export function readSentryEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): SentryEnvironment {
  const dsn = env.SENTRY_DSN ?? '';
  return {
    enabled: env.SENTRY_ENABLED === 'true' && dsn.trim().length > 0,
    dsn,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV ?? 'development',
    release: env.SENTRY_RELEASE ?? '',
    tracesSampleRate: parseSampleRate(env.SENTRY_TRACES_SAMPLE_RATE, 0.1),
    profilesSampleRate: parseSampleRate(env.SENTRY_PROFILES_SAMPLE_RATE, 0),
    profileLifecycle:
      env.SENTRY_PROFILE_LIFECYCLE === 'manual' ? 'manual' : 'trace',
    debug: env.SENTRY_DEBUG === 'true',
  };
}

export function buildSentryInitOptions(
  env: NodeJS.ProcessEnv = process.env,
): Sentry.NodeOptions | undefined {
  const config = readSentryEnvironment(env);
  if (!config.enabled) {
    return undefined;
  }

  const profilingEnabled = config.profilesSampleRate > 0;
  const integrations: Sentry.NodeOptions['integrations'] = [
    Sentry.postgresIntegration({ ignoreConnectSpans: true }),
    Sentry.nestIntegration({ monitorCronJobs: false }),
    ...(profilingEnabled ? [nodeProfilingIntegration()] : []),
  ];

  return {
    dsn: config.dsn,
    environment: config.environment,
    release: config.release || undefined,
    debug: config.debug,
    ...(config.tracesSampleRate > 0
      ? { tracesSampleRate: config.tracesSampleRate }
      : {}),
    ...(profilingEnabled
      ? {
          profileSessionSampleRate: config.profilesSampleRate,
          profileLifecycle: config.profileLifecycle,
        }
      : {}),
    integrations,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      frameContextLines: 3,
    },
    maxBreadcrumbs: 50,
    shutdownTimeout: 2000,
    beforeSend: sanitizeEvent,
    beforeSendSpan: sanitizeSpan,
    beforeBreadcrumb: sanitizeBreadcrumb,
  };
}
