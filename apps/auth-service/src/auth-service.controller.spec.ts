import { Test, TestingModule } from '@nestjs/testing';
import { AuthServiceController } from './auth-service.controller';
import { AuthServiceService } from './auth-service.service';

describe('AuthServiceController', () => {
  let authServiceController: AuthServiceController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AuthServiceController],
      providers: [AuthServiceService],
    }).compile();

    authServiceController = app.get<AuthServiceController>(AuthServiceController);
  });

  describe('root', () => {
    it('should return "Hello from Auth Service!"', () => {
      expect(authServiceController.getHello()).toBe('Hello from Auth Service!');
    });
  });

  describe('register and login', () => {
    it('should register, validate and login a user', () => {
      const registered = authServiceController.register({
        username: 'alice',
        email: 'alice@example.com',
        password: 'secret',
      });

      expect(registered.user.username).toBe('alice');
      expect(authServiceController.validate(registered.accessToken)).toEqual(registered.user);
      expect(authServiceController.login({ username: 'alice', password: 'secret' }).user).toEqual(
        registered.user,
      );
    });

    it('should reject invalid credentials', () => {
      expect(() =>
        authServiceController.login({ username: 'alice', password: 'wrong' }),
      ).toThrow();
    });
  });
});
