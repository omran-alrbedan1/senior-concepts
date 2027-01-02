import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { of } from 'rxjs';
import { AUTH_SERVICE, USERS_SERVICE } from '@app/common';
import { ApiGatewayController } from './api-gateway.controller';
import { ApiGatewayService } from './api-gateway.service';

describe('ApiGatewayController', () => {
  let apiGatewayController: ApiGatewayController;
  let authSend: jest.Mock;
  let usersSend: jest.Mock;

  beforeEach(async () => {
    authSend = jest.fn();
    usersSend = jest.fn();
    const app: TestingModule = await Test.createTestingModule({
      controllers: [ApiGatewayController],
      providers: [
        ApiGatewayService,
        {
          provide: ConfigService,
          useValue: { get: (_key: string, defaultValue?: unknown) => defaultValue },
        },
        { provide: AUTH_SERVICE, useValue: { send: authSend } },
        { provide: USERS_SERVICE, useValue: { send: usersSend } },
      ],
    }).compile();

    apiGatewayController = app.get<ApiGatewayController>(ApiGatewayController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(apiGatewayController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should aggregate greetings from both services with non-null payloads', async () => {
      authSend.mockReturnValue(of('Hello from Auth Service!'));
      usersSend.mockReturnValue(of('Hello from Users Service!'));

      const result = await apiGatewayController.getHealth();

      expect(authSend).toHaveBeenCalledWith('auth.hello', {});
      expect(usersSend).toHaveBeenCalledWith('users.hello', {});
      expect(result).toEqual({
        gateway: 'Hello World!',
        auth: 'Hello from Auth Service!',
        users: 'Hello from Users Service!',
      });
    });
  });

  describe('users', () => {
    it('should forward create to users service', async () => {
      const user = { id: '1', username: 'alice', email: 'alice@example.com', createdAt: 'now' };
      usersSend.mockReturnValue(of(user));

      const result = await apiGatewayController.createUser({
        username: 'alice',
        email: 'alice@example.com',
      });

      expect(usersSend).toHaveBeenCalledWith('users.create', {
        username: 'alice',
        email: 'alice@example.com',
      });
      expect(result).toEqual(user);
    });
  });
});
