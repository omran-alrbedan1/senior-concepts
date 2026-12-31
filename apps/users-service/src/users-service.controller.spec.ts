import { Test, TestingModule } from '@nestjs/testing';
import { UsersServiceController } from './users-service.controller';
import { UsersServiceService } from './users-service.service';

describe('UsersServiceController', () => {
  let usersServiceController: UsersServiceController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [UsersServiceController],
      providers: [UsersServiceService],
    }).compile();

    usersServiceController = app.get<UsersServiceController>(UsersServiceController);
  });

  describe('root', () => {
    it('should return "Hello from Users Service!"', () => {
      expect(usersServiceController.getHello()).toBe('Hello from Users Service!');
    });
  });

  describe('users CRUD', () => {
    it('should create, find, update and remove a user', () => {
      const created = usersServiceController.create({
        username: 'alice',
        email: 'alice@example.com',
      });
      expect(usersServiceController.findAll()).toHaveLength(1);
      expect(usersServiceController.findOne(created.id)).toEqual(created);

      const updated = usersServiceController.update({ id: created.id, dto: { username: 'alice2' } });
      expect(updated.username).toBe('alice2');
      expect(usersServiceController.remove(created.id)).toEqual({ deleted: true, id: created.id });
      expect(usersServiceController.findAll()).toHaveLength(0);
    });

    it('should throw when user does not exist', () => {
      expect(() => usersServiceController.findOne('missing')).toThrow();
    });
  });
});
