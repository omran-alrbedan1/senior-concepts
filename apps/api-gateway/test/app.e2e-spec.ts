import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as request from 'supertest';
import { of } from 'rxjs';
import { AUTH_SERVICE, createHttpValidationPipe, USERS_SERVICE } from '@app/common';
import { ApiGatewayModule } from './../src/api-gateway.module';

describe('ApiGatewayController (e2e)', () => {
  let app: INestApplication;
  let authSend: jest.Mock;
  let usersSend: jest.Mock;

  beforeEach(async () => {
    authSend = jest.fn();
    usersSend = jest.fn();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [ApiGatewayModule],
    })
      .overrideProvider(AUTH_SERVICE)
      .useValue({ send: authSend })
      .overrideProvider(USERS_SERVICE)
      .useValue({ send: usersSend })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(createHttpValidationPipe());
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer()).get('/').expect(200).expect('Hello World!');
  });

  it('requires authentication on protected routes', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(401);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('rejects invalid DTO bodies with 400 before calling microservices', async () => {
    authSend.mockReturnValue(
      of({
        id: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
        username: 'admin',
        email: 'admin@example.com',
        createdAt: '2027-01-01T00:00:00.000Z',
      }),
    );

    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', 'access_token=3fa85f64-5717-4562-b3fc-2c963f66afa6')
      .send({ username: "' OR '1'='1", email: 'bad-email' })
      .expect(400);

    expect(usersSend).not.toHaveBeenCalled();
  });

  it('forwards valid authenticated requests to microservices', async () => {
    const user = {
      id: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      username: 'alice',
      email: 'alice@example.com',
      createdAt: '2027-01-01T00:00:00.000Z',
    };
    usersSend.mockReturnValue(of(user));
    authSend.mockReturnValue(of(user));

    await request(app.getHttpServer())
      .post('/users')
      .set('Cookie', `access_token=${user.id}`)
      .send({ username: 'alice', email: 'alice@example.com' })
      .expect(201)
      .expect(user);

    expect(usersSend).toHaveBeenCalledWith('users.create', {
      username: 'alice',
      email: 'alice@example.com',
    });
  });
});
