import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import configuration from '../src/config/configuration.js';
import { validationSchema } from '../src/config/validation.schema.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { UsersModule } from '../src/users/users.module.js';
import { User } from '../src/users/entities/user.entity.js';
import { RefreshSession } from '../src/sessions/entities/refresh-session.entity.js';
import { PasswordResetToken } from '../src/password-reset/entities/password-reset-token.entity.js';
import { MailService } from '../src/mail/mail.service.js';
import { ResponseEnvelopeInterceptor } from '../src/common/interceptors/response-envelope.interceptor.js';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter.js';

const TEST_ENV = {
  NODE_ENV: 'test',
  PORT: '3001',
  APP_URL: 'http://localhost:3001',
  DB_HOST: process.env.DB_HOST ?? 'localhost',
  DB_PORT: process.env.DB_PORT ?? '5435',
  DB_USERNAME: process.env.DB_USERNAME ?? 'postgres',
  DB_PASSWORD: process.env.DB_PASSWORD ?? 'postgres',
  DB_NAME: process.env.DB_NAME ?? 'senior_dev_auth_test',
  DB_SSL: 'false',
  JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret-32',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'test-refresh-secret-test-refresh-secret-32',
  JWT_REFRESH_EXPIRES_IN: '7d',
  PASSWORD_RESET_TOKEN_EXPIRES_IN_MINUTES: '15',
  EMAIL_VERIFICATION_TOKEN_EXPIRES_IN_MINUTES: '60',
  BCRYPT_SALT_ROUNDS: '10',
  PASSWORD_BREACH_CHECK_ENABLED: 'false',
};

for (const [k, v] of Object.entries(TEST_ENV)) process.env[k] = v;

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let mail: { sendPasswordReset: ReturnType<typeof vi.fn>; sendEmailVerification: ReturnType<typeof vi.fn> };

  beforeAll(async () => {
    mail = {
      sendPasswordReset: vi.fn().mockResolvedValue(undefined),
      sendEmailVerification: vi.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [...configuration], validationSchema, envFilePath: [] }),
        TypeOrmModule.forRootAsync({
          useFactory: () => ({
            type: 'postgres',
            host: process.env.DB_HOST,
            port: Number(process.env.DB_PORT),
            username: process.env.DB_USERNAME,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            autoLoadEntities: true,
            synchronize: true,
            dropSchema: true,
          }),
        }),
        UsersModule,
        AuthModule,
      ],
    })
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  const resetDb = async () => {
    await dataSource.getRepository(PasswordResetToken).createQueryBuilder().delete().execute();
    await dataSource.getRepository(RefreshSession).createQueryBuilder().delete().execute();
    await dataSource.getRepository(User).createQueryBuilder().delete().execute();
  };

  const register = (overrides: Record<string, string> = {}) =>
    request(app.getHttpServer())
      .post('/auth/register')
      .send({ email: 'user@example.com', password: 'Str0ngP@ss!!', ...overrides });

  const login = (overrides: Record<string, string> = {}) =>
    request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'Str0ngP@ss!!', ...overrides });

  it('registers a user and prevents duplicates', async () => {
    await resetDb();
    const res = await register();
    expect(res.status).toBe(201);
    expect(res.body.message).toBe('User registered successfully');
    expect(res.body.data.user.email).toBe('user@example.com');
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(typeof res.body.date).toBe('string');

    const dup = await register();
    expect(dup.status).toBe(409);
    expect(dup.body.message).toBe('An account with this email already exists');
    expect(dup.body.date).toBeTruthy();
  });

  it('logs in, returns tokens, and /me works; rejects bad creds/token', async () => {
    await resetDb();
    await register();
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Login successful');
    expect(res.body.data.tokens.accessToken).toBeTruthy();
    expect(res.body.data.tokens.refreshToken).toBeTruthy();
    expect(res.body.date).toBeTruthy();

    const me = await request(app.getHttpServer()).get('/auth/me').set('Authorization', `Bearer ${res.body.data.tokens.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.message).toBe('Profile fetched successfully');
    expect(me.body.data.user.email).toBe('user@example.com');

    expect((await login({ password: 'wrongpass' })).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/auth/me')).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/auth/me').set('Authorization', 'Bearer garbage')).status).toBe(401);
  });

  it('refresh rotates token and detects reuse', async () => {
    await resetDb();
    await register();
    const oldRefresh = (await login()).body.data.tokens.refreshToken;
    const refreshed = await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: oldRefresh });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.message).toBe('Tokens refreshed successfully');
    const newRefresh = refreshed.body.data.tokens.refreshToken;
    expect(newRefresh).not.toBe(oldRefresh);

    expect((await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: oldRefresh })).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: newRefresh })).status).toBe(401);
  });

  it('logout revokes current session and logout-all revokes all', async () => {
    await resetDb();
    await register();
    const a = await login();
    const b = await login();

    expect((await request(app.getHttpServer()).post('/auth/logout').send({ refreshToken: a.body.data.tokens.refreshToken })).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: a.body.data.tokens.refreshToken })).status).toBe(401);

    expect((await request(app.getHttpServer()).post('/auth/logout-all').set('Authorization', `Bearer ${b.body.data.tokens.accessToken}`)).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: b.body.data.tokens.refreshToken })).status).toBe(401);
  });

  it('forgot/reset password flow is safe, single-use, and revokes sessions', async () => {
    await resetDb();
    await register();
    const loginRes = await login();
    mail.sendPasswordReset.mockClear();

    const forgot = await request(app.getHttpServer()).post('/auth/forgot-password').send({ email: 'user@example.com' });
    expect(forgot.status).toBe(200);
    expect(forgot.body.message).toMatch(/If an account/);
    const rawToken = mail.sendPasswordReset.mock.calls[0][0].resetToken as string;
    expect(rawToken).toBeTruthy();

    const reset = await request(app.getHttpServer()).post('/auth/reset-password').send({ token: rawToken, newPassword: 'N3wStr0ngP@ss!!' });
    expect(reset.status).toBe(200);

    expect((await login({ password: 'Str0ngP@ss!!' })).status).toBe(401);
    expect((await login({ password: 'N3wStr0ngP@ss!!' })).status).toBe(200);
    expect((await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken: loginRes.body.data.tokens.refreshToken })).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/auth/reset-password').send({ token: rawToken, newPassword: 'AnotherP@ss1!' })).status).toBe(400);

    const unknown = await request(app.getHttpServer()).post('/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toMatch(/If an account/);
  });

  it('change-password requires auth and revokes sessions', async () => {
    await resetDb();
    await register();
    const loginRes = await login();

    const changed = await request(app.getHttpServer())
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${loginRes.body.data.tokens.accessToken}`)
      .send({ currentPassword: 'Str0ngP@ss!!', newPassword: 'An0therStr0ng!' });
    expect(changed.status).toBe(200);

    expect((await login({ password: 'Str0ngP@ss!!' })).status).toBe(401);
    expect((await login({ password: 'An0therStr0ng!' })).status).toBe(200);
  });

  it('blocks protected route without token', async () => {
    await resetDb();
    const res = await request(app.getHttpServer()).post('/auth/logout-all');
    expect(res.status).toBe(401);
    expect(typeof res.body.date).toBe('string');
  });
});

