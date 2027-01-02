import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { throwError, of } from 'rxjs';
import {
  AUTH_PATTERNS,
  AUTH_SERVICE,
  createHttpValidationPipe,
  USERS_PATTERNS,
  USERS_SERVICE,
} from '@app/common';
import { ApiGatewayModule } from './api-gateway.module';

const TOKEN = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const AUTH_COOKIE = `access_token=${TOKEN}`;

const USER = {
  id: TOKEN,
  username: 'alice',
  email: 'alice@example.com',
  createdAt: '2027-01-01T00:00:00.000Z',
};

describe('ApiGateway HTTP validation, auth & CSRF protection', () => {
  let app: INestApplication;
  let port: number;
  let authSend: jest.Mock;
  let usersSend: jest.Mock;

  async function buildApp(configOverrides: Record<string, unknown> = {}) {
    authSend = jest.fn((pattern: string) => {
      if (pattern === AUTH_PATTERNS.VALIDATE) {
        return of(USER);
      }
      if (pattern === AUTH_PATTERNS.LOGOUT) {
        return of({ loggedOut: true });
      }
      return of({ accessToken: TOKEN, user: USER });
    });
    usersSend = jest.fn().mockReturnValue(of(USER));

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [ApiGatewayModule],
    })
      .overrideProvider(AUTH_SERVICE)
      .useValue({ send: authSend })
      .overrideProvider(USERS_SERVICE)
      .useValue({ send: usersSend })
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string, defaultValue?: unknown) =>
          key in configOverrides ? configOverrides[key] : defaultValue,
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createHttpValidationPipe());
    await app.init();
    await app.listen(0, '127.0.0.1');
    port = (app.getHttpServer().address() as { port: number }).port;
  }

  beforeEach(() => buildApp());

  afterEach(async () => {
    await app.close();
  });

  it('issues HttpOnly SameSite=Strict host-only cookie on login and register', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'alice', password: 'secret123' })
      .expect(200);

    const loginCookie = (loginRes.headers['set-cookie'] as unknown as string[])[0];
    expect(loginCookie).toContain(`${AUTH_COOKIE};`);
    expect(loginCookie).toContain('Max-Age=3600');
    expect(loginCookie).toContain('Path=/');
    expect(loginCookie).toContain('HttpOnly');
    expect(loginCookie).toContain('SameSite=Strict');
    expect(loginCookie).not.toContain('Domain=');
    expect(loginCookie).not.toContain('Secure');

    const registerRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ username: 'bob', email: 'bob@example.com', password: 'secret123' })
      .expect(201);

    const registerCookie = (registerRes.headers['set-cookie'] as unknown as string[])[0];
    expect(registerCookie).toContain('SameSite=Strict');
    expect(registerCookie).toContain('HttpOnly');
  });

  it('sets Secure attribute on auth cookie when Secure is enabled', async () => {
    await app.close();
    await buildApp({
      NODE_ENV: 'production',
      COOKIE_SECURE: true,
      COOKIE_SAMESITE: 'lax',
      CORS_ORIGINS: 'https://app.example.com',
    });

    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'alice', password: 'secret123' })
      .expect(200);

    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('HttpOnly');
  });

  it('never sets an auth cookie on failed login', async () => {
    authSend.mockReturnValue(
      throwError(() => ({
        statusCode: 401,
        message: 'Invalid credentials',
        error: 'Unauthorized',
      })),
    );

    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: "' OR '1'='1", password: 'whatever' })
      .expect(401);

    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body.message).toBe('Invalid credentials');
  });

  it('requires authentication on /users routes and accepts cookie or Bearer tokens', async () => {
    await request(app.getHttpServer()).get('/users').expect(401);
    expect(usersSend).not.toHaveBeenCalled();

    const cookieRes = await request(app.getHttpServer())
      .get('/users')
      .set('Cookie', AUTH_COOKIE)
      .expect(200);
    expect(cookieRes.body).toEqual(USER);
    expect(authSend).toHaveBeenCalledWith(AUTH_PATTERNS.VALIDATE, { token: TOKEN });

    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);
  });

  it('rejects invalid or unknown session cookies with 401', async () => {
    authSend.mockImplementation((pattern: string) =>
      pattern === AUTH_PATTERNS.VALIDATE
        ? throwError(() => ({ statusCode: 401, message: 'Invalid or expired token' }))
        : of({ accessToken: TOKEN, user: USER }),
    );

    await request(app.getHttpServer())
      .get('/users')
      .set('Cookie', AUTH_COOKIE)
      .expect(401);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('blocks cross-site state-changing requests even with a valid session cookie', async () => {
    const crossSiteRequests = [
      request(app.getHttpServer()).post('/users').send({ username: 'mallory', email: 'm@evil.com' }),
      request(app.getHttpServer()).patch(`/users/${TOKEN}`).send({ username: 'mallory' }),
      request(app.getHttpServer()).delete(`/users/${TOKEN}`),
    ];

    for (const req of crossSiteRequests) {
      await req
        .set('Cookie', AUTH_COOKIE)
        .set('Origin', 'https://evil.example.com')
        .set('Sec-Fetch-Site', 'cross-site')
        .expect(403);
    }

    expect(usersSend).not.toHaveBeenCalled();
    expect(authSend).not.toHaveBeenCalled();
  });

  it('blocks Sec-Fetch-Site cross-site requests even without an Origin header', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ username: 'mallory', email: 'm@evil.com' })
      .expect(403);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('blocks cross-site login CSRF and forced logout attempts', async () => {
    await request(app.getHttpServer())
      .post('/auth/login')
      .set('Origin', 'https://evil.example.com')
      .set('Sec-Fetch-Site', 'cross-site')
      .send({ username: 'alice', password: 'secret123' })
      .expect(403);

    const logoutRes = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', AUTH_COOKIE)
      .set('Origin', 'https://evil.example.com')
      .expect(403);

    expect(logoutRes.headers['set-cookie']).toBeUndefined();
    expect(authSend).not.toHaveBeenCalled();
  });

  it('allows same-origin requests, allowed CORS origins, and non-browser clients', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .set('Origin', `http://127.0.0.1:${port}`)
      .set('Sec-Fetch-Site', 'same-origin')
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .set('Origin', 'http://localhost:5173')
      .set('Sec-Fetch-Site', 'same-site')
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(201);
  });

  it('clears the auth cookie and revokes the token on logout', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', AUTH_COOKIE)
      .expect(200);

    expect(res.body).toEqual({ loggedOut: true });
    expect(authSend).toHaveBeenCalledWith(AUTH_PATTERNS.LOGOUT, { token: TOKEN });

    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toContain('access_token=;');
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
  });

  it('still clears the cookie on logout if server-side revocation fails', async () => {
    authSend.mockImplementation((pattern: string) =>
      pattern === AUTH_PATTERNS.LOGOUT
        ? throwError(() => ({ statusCode: 500, message: 'boom' }))
        : of(USER),
    );

    const res = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', AUTH_COOKIE)
      .expect(200);

    expect((res.headers['set-cookie'] as unknown as string[])[0]).toContain('access_token=;');
  });

  it('blocks SQL injection in create-user body with HTTP 400 before reaching microservice', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .send({ username: "' OR '1'='1", email: 'evil@example.com' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .send({ username: 'ok_user', email: 'evil@example.com', role: 'admin' })
      .expect(400);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('rejects non-UUID path parameters with HTTP 400', async () => {
    await request(app.getHttpServer())
      .get("/users/' OR '1'='1")
      .set('Cookie', AUTH_COOKIE)
      .expect(400);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('preserves RPC validation 400 responses coming back from TCP microservices', async () => {
    usersSend.mockImplementation((pattern: string) => {
      if (pattern === USERS_PATTERNS.CREATE) {
        return throwError(() => ({
          statusCode: 400,
          message: ['email must be an email'],
          error: 'Bad Request',
        }));
      }
      return of(USER);
    });

    const res = await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', AUTH_COOKIE)
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(400);

    expect(res.body).toEqual({
      statusCode: 400,
      message: ['email must be an email'],
      error: 'Bad Request',
    });
  });

  it('sends remove and token validation payloads with validated params', async () => {
    usersSend.mockReturnValue(of({ deleted: true, id: TOKEN }));

    await request(app.getHttpServer())
      .delete(`/users/${TOKEN}`)
      .set('Cookie', AUTH_COOKIE)
      .expect(200);
    expect(usersSend).toHaveBeenCalledWith('users.remove', { id: TOKEN });

    await request(app.getHttpServer())
      .get('/auth/validate')
      .query({ token: TOKEN })
      .expect(200);
    expect(authSend).toHaveBeenCalledWith('auth.validate', { token: TOKEN });

    await request(app.getHttpServer())
      .get('/auth/validate')
      .set('Cookie', AUTH_COOKIE)
      .expect(200)
      .expect(USER);
  });
});
