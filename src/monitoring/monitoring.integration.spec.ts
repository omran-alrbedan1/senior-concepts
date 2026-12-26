import { Controller, Get, Global, HttpException, HttpStatus, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as Sentry from '@sentry/nestjs';
import { DataSource } from 'typeorm';
import type { Envelope, Transport } from '@sentry/core';
import configuration from '../config/configuration';
import { validationSchema } from '../config/validation.schema';
import { MonitoringModule } from './monitoring.module';
import { buildSentryInitOptions } from './sentry.config';

const VALID_DSN = 'https://publicKey@o1.ingest.sentry.io/42';

@Controller('probe')
class ProbeController {
  @Get('ok')
  ok(): { status: string } {
    return { status: 'ok' };
  }

  @Get('bad-request')
  badRequest(): never {
    throw new HttpException('Invalid input', HttpStatus.BAD_REQUEST);
  }

  @Get('server-error')
  serverError(): never {
    throw new HttpException('Simulated failure', HttpStatus.INTERNAL_SERVER_ERROR);
  }

  @Get('unexpected')
  unexpected(): never {
    throw new Error('Unexpected probe exception');
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DataSource,
      useValue: { query: jest.fn().mockResolvedValue([{ version: 'PostgreSQL 16' }]) },
    },
  ],
  exports: [DataSource],
})
class TestDatabaseModule {}

async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        load: [configuration],
        validationSchema,
        ignoreEnvFile: true,
      }),
      TestDatabaseModule,
      MonitoringModule.forRoot(),
    ],
    controllers: [ProbeController],
  }).compile();

  const app = moduleRef.createNestApplication();
  app.useLogger(false);
  await app.listen(0);
  return app;
}

async function requestUrl(app: INestApplication, path: string): Promise<Response> {
  const server = app.getHttpServer() as ReturnType<INestApplication['getHttpServer']> & {
    address(): { port: number } | null;
  };
  const address = server.address();
  if (!address) {
    throw new Error('Test server is not listening');
  }
  return fetch(`http://127.0.0.1:${address.port}${path}`);
}

describe('Monitoring integration', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env.DB_USERNAME = 'postgres';
    process.env.DB_PASSWORD = 'postgres';
    process.env.DB_NAME = 'database_backup_db';
    process.env.SENTRY_ENABLED = 'false';
    process.env.SENTRY_DSN = '';
    process.env.SENTRY_TRACES_SAMPLE_RATE = '0';
    process.env.MONITORING_EXAMPLES_ENABLED = 'false';
  });

  afterEach(async () => {
    await Sentry.close(2000);
    process.env = { ...savedEnv };
  });

  it('starts with Sentry disabled, handles HTTP errors, and hides example endpoints', async () => {
    const app = await createApp();
    try {
      expect((await requestUrl(app, '/probe/ok')).status).toBe(200);
      expect((await requestUrl(app, '/probe/bad-request')).status).toBe(400);
      expect((await requestUrl(app, '/probe/server-error')).status).toBe(500);
      expect((await requestUrl(app, '/probe/unexpected')).status).toBe(500);
      expect((await requestUrl(app, '/monitoring-examples/test-error')).status).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('captures unexpected errors and 5xx HTTP exceptions once with valid Sentry config', async () => {
    const envelopes: Envelope[] = [];
    const transport = (): Transport => ({
      send: async (envelope: Envelope) => {
        envelopes.push(envelope);
        return { statusCode: 200 };
      },
      flush: async () => true,
    });

    process.env.SENTRY_ENABLED = 'true';
    process.env.SENTRY_DSN = VALID_DSN;
    process.env.SENTRY_ENVIRONMENT = 'test';
    process.env.SENTRY_TRACES_SAMPLE_RATE = '0';
    process.env.MONITORING_EXAMPLES_ENABLED = 'true';

    const options = buildSentryInitOptions();
    expect(options).toBeDefined();
    Sentry.init({ ...options, enableRuntimeChannelInjection: false, transport });

    const app = await createApp();
    try {
      expect((await requestUrl(app, '/probe/bad-request')).status).toBe(400);
      expect((await requestUrl(app, '/probe/server-error')).status).toBe(500);
      expect((await requestUrl(app, '/probe/unexpected')).status).toBe(500);
      expect((await requestUrl(app, '/monitoring-examples/test-error')).status).toBe(500);
      expect((await requestUrl(app, '/monitoring-examples/manual-capture')).status).toBe(200);

      await Sentry.flush(2000);

      const collectEventPayloads = (value: unknown): Record<string, unknown>[] => {
        if (!Array.isArray(value)) {
          return [];
        }
        const header = value[0] as { type?: string } | undefined;
        if (header && typeof header === 'object' && header.type === 'event') {
          return [value[1] as Record<string, unknown>];
        }
        return value.flatMap(collectEventPayloads);
      };

      const messages = envelopes
        .flatMap(collectEventPayloads)
        .map((event) => JSON.stringify(event.exception ?? event.message ?? ''));

      expect(messages.filter((text) => text.includes('Unexpected probe exception')).length).toBe(1);
      expect(messages.filter((text) => text.includes('Simulated failure')).length).toBe(1);
      expect(messages.filter((text) => text.includes('Sentry monitoring test exception')).length).toBe(1);
      expect(messages.filter((text) => text.includes('Manual exception capture example')).length).toBe(1);
      expect(messages.some((text) => text.includes('Invalid input'))).toBe(false);
      expect(messages.some((text) => text.includes('never-send-this'))).toBe(false);
      expect(messages.some((text) => text.includes('secret-should-be-filtered'))).toBe(false);
    } finally {
      await app.close();
    }
  });
});
