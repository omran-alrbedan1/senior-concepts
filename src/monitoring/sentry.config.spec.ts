import { validationSchema } from '../config/validation.schema';
import { buildSentryInitOptions, readSentryEnvironment } from './sentry.config';

const VALID_DSN = 'https://publicKey@o1.ingest.sentry.io/42';

describe('Sentry configuration', () => {
  describe('readSentryEnvironment', () => {
    it('disables Sentry when enabled flag is not true', () => {
      const result = readSentryEnvironment({ SENTRY_DSN: VALID_DSN });
      expect(result.enabled).toBe(false);
    });

    it('disables Sentry when DSN is missing even if enabled', () => {
      const result = readSentryEnvironment({ SENTRY_ENABLED: 'true' });
      expect(result.enabled).toBe(false);
    });

    it('reads defaults and explicit values', () => {
      const result = readSentryEnvironment({
        SENTRY_ENABLED: 'true',
        SENTRY_DSN: VALID_DSN,
        NODE_ENV: 'production',
        SENTRY_RELEASE: 'database-backup@1.2.3',
        SENTRY_TRACES_SAMPLE_RATE: '0.25',
        SENTRY_PROFILES_SAMPLE_RATE: '0.5',
        SENTRY_PROFILE_LIFECYCLE: 'manual',
        SENTRY_DEBUG: 'true',
      });

      expect(result).toEqual({
        enabled: true,
        dsn: VALID_DSN,
        environment: 'production',
        release: 'database-backup@1.2.3',
        tracesSampleRate: 0.25,
        profilesSampleRate: 0.5,
        profileLifecycle: 'manual',
        debug: true,
      });
    });

    it('falls back for invalid sample rates', () => {
      const result = readSentryEnvironment({
        SENTRY_TRACES_SAMPLE_RATE: 'not-a-number',
        SENTRY_PROFILES_SAMPLE_RATE: '2',
      });
      expect(result.tracesSampleRate).toBe(0.1);
      expect(result.profilesSampleRate).toBe(0);
    });
  });

  describe('buildSentryInitOptions', () => {
    it('returns undefined when monitoring is disabled', () => {
      expect(buildSentryInitOptions({ NODE_ENV: 'development' })).toBeUndefined();
    });

    it('builds privacy-first options with database and Nest integrations', () => {
      const options = buildSentryInitOptions({
        SENTRY_ENABLED: 'true',
        SENTRY_DSN: VALID_DSN,
        SENTRY_ENVIRONMENT: 'production',
        SENTRY_RELEASE: 'app@1.0.0',
        SENTRY_TRACES_SAMPLE_RATE: '0.2',
      });

      expect(options).toBeDefined();
      expect(options?.dsn).toBe(VALID_DSN);
      expect(options?.environment).toBe('production');
      expect(options?.release).toBe('app@1.0.0');
      expect(options?.tracesSampleRate).toBe(0.2);
      expect(options?.profileSessionSampleRate).toBeUndefined();
      expect(options?.dataCollection).toMatchObject({
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        stackFrameVariables: false,
      });
      expect(options?.beforeSend).toBeInstanceOf(Function);
      expect(options?.beforeSendSpan).toBeInstanceOf(Function);
      expect(options?.beforeBreadcrumb).toBeInstanceOf(Function);
      expect(options?.integrations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: expect.stringMatching(/postgres/i) }),
          expect.objectContaining({ name: expect.stringMatching(/nest/i) }),
        ]),
      );
    });

    it('enables profiling only when profile sample rate is positive', () => {
      const options = buildSentryInitOptions({
        SENTRY_ENABLED: 'true',
        SENTRY_DSN: VALID_DSN,
        SENTRY_PROFILES_SAMPLE_RATE: '0.25',
        SENTRY_PROFILE_LIFECYCLE: 'trace',
      });

      expect(options?.profileSessionSampleRate).toBe(0.25);
      expect(options?.profileLifecycle).toBe('trace');
      expect(options?.integrations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'ProfilingIntegration' }),
        ]),
      );
    });

    it('omits tracing option when sample rate is zero', () => {
      const options = buildSentryInitOptions({
        SENTRY_ENABLED: 'true',
        SENTRY_DSN: VALID_DSN,
        SENTRY_TRACES_SAMPLE_RATE: '0',
      });

      expect(options?.tracesSampleRate).toBeUndefined();
    });
  });

  describe('validationSchema', () => {
    const baseEnv = {
      DB_USERNAME: 'postgres',
      DB_PASSWORD: 'postgres',
      DB_NAME: 'database_backup_db',
    };

    it('accepts valid Sentry settings', () => {
      const { error, value } = validationSchema.validate({
        ...baseEnv,
        SENTRY_ENABLED: 'true',
        SENTRY_DSN: VALID_DSN,
        SENTRY_ENVIRONMENT: 'production',
        SENTRY_TRACES_SAMPLE_RATE: 0.1,
        SENTRY_PROFILES_SAMPLE_RATE: 0,
      });
      expect(error).toBeUndefined();
      expect(value.SENTRY_ENABLED).toBe(true);
      expect(value.SENTRY_ENVIRONMENT).toBe('production');
    });

    it('rejects invalid sample rates, DSN and environment names', () => {
      expect(
        validationSchema.validate({
          ...baseEnv,
          SENTRY_TRACES_SAMPLE_RATE: 1.5,
        }).error,
      ).toBeDefined();

      expect(
        validationSchema.validate({
          ...baseEnv,
          SENTRY_DSN: 'not-a-uri',
        }).error,
      ).toBeDefined();

      expect(
        validationSchema.validate({
          ...baseEnv,
          SENTRY_ENVIRONMENT: 'bad env/name',
        }).error,
      ).toBeDefined();
    });

    it('defaults SENTRY_ENVIRONMENT to NODE_ENV', () => {
      const { value } = validationSchema.validate({
        ...baseEnv,
        NODE_ENV: 'production',
      });
      expect(value.SENTRY_ENVIRONMENT).toBe('production');
    });
  });
});
