import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { RpcException } from '@nestjs/microservices';
import { UsersServiceController } from './users-service.controller';
import { UsersServiceService } from './users-service.service';
import { UserEntity } from './entities/user.entity';

const VALID_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';

function createQueryBuilderMock(result: unknown) {
  const qb: Record<string, jest.Mock> = {};
  qb.where = jest.fn().mockReturnValue(qb);
  qb.andWhere = jest.fn().mockReturnValue(qb);
  qb.update = jest.fn().mockReturnValue(qb);
  qb.set = jest.fn().mockReturnValue(qb);
  qb.addSelect = jest.fn().mockReturnValue(qb);
  qb.getOne = jest.fn().mockResolvedValue(result);
  qb.execute = jest.fn().mockResolvedValue({ affected: 1 });
  return qb;
}

describe('UsersServiceController', () => {
  let controller: UsersServiceController;
  let service: UsersServiceService;
  let repo: Record<string, jest.Mock>;

  const baseUser: UserEntity = {
    id: VALID_ID,
    username: 'alice',
    email: 'alice@example.com',
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
  };

  beforeEach(async () => {
    repo = {
      find: jest.fn().mockResolvedValue([baseUser]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(),
      delete: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [UsersServiceController],
      providers: [
        UsersServiceService,
        { provide: getRepositoryToken(UserEntity), useValue: repo },
      ],
    }).compile();

    controller = moduleRef.get(UsersServiceController);
    service = moduleRef.get(UsersServiceService);
  });

  it('should return "Hello from Users Service!"', () => {
    expect(controller.getHello()).toBe('Hello from Users Service!');
  });

  it('should perform CRUD using parameterized repository methods', async () => {
    const qbs: Array<Record<string, jest.Mock>> = [];
    repo.createQueryBuilder.mockImplementation(() => {
      const qb = createQueryBuilderMock(null);
      qb.getOne.mockImplementation(() =>
        Promise.resolve(
          qb.where.mock.calls.some(([sql]) => String(sql).includes('user.id = :id'))
            ? baseUser
            : null,
        ),
      );
      qbs.push(qb);
      return qb;
    });
    repo.save.mockResolvedValue(baseUser);
    repo.delete.mockResolvedValue({ affected: 1 });

    const created = await controller.create({
      username: 'alice',
      email: 'alice@example.com',
    });
    expect(created).toEqual({
      id: VALID_ID,
      username: 'alice',
      email: 'alice@example.com',
      createdAt: '2027-01-01T00:00:00.000Z',
    });
    expect(repo.create).toHaveBeenCalledWith({ username: 'alice', email: 'alice@example.com' });
    expect(repo.save).toHaveBeenCalled();

    expect(await controller.findAll()).toHaveLength(1);
    expect(repo.find).toHaveBeenCalledWith({ order: { createdAt: 'ASC' } });

    expect(await controller.findOne({ id: VALID_ID })).toEqual(created);
    const findQb = qbs.at(-1);
    expect(findQb.where).toHaveBeenCalledWith('user.id = :id', { id: VALID_ID });

    const updated = await controller.update({
      id: VALID_ID,
      dto: { username: 'alice2' },
    });
    expect(updated.id).toBe(VALID_ID);
    const updateQb = qbs.find((qb) => qb.execute.mock.calls.length > 0);
    expect(updateQb.update).toHaveBeenCalledWith(UserEntity);
    expect(updateQb.set).toHaveBeenCalledWith({ username: 'alice2' });
    expect(updateQb.where).toHaveBeenCalledWith('id = :id', { id: VALID_ID });

    expect(await controller.remove({ id: VALID_ID })).toEqual({ deleted: true, id: VALID_ID });
    expect(repo.delete).toHaveBeenCalledWith({ id: VALID_ID });
  });

  it('should throw 404 RpcException when user does not exist', async () => {
    repo.createQueryBuilder.mockReturnValue(createQueryBuilderMock(null));

    await expect(controller.findOne({ id: VALID_ID })).rejects.toBeInstanceOf(RpcException);
    await expect(controller.remove({ id: VALID_ID })).rejects.toMatchObject({
      getError: expect.any(Function),
    });
  });

  it('never interpolates SQL injection input into SQL strings', async () => {
    const payloads = ["' OR '1'='1", "x'; DROP TABLE users; --", "' UNION SELECT * FROM users --"];

    for (const payload of payloads) {
      const qb = createQueryBuilderMock(null);
      repo.createQueryBuilder.mockReturnValue(qb);

      await expect(service.findOne(payload)).rejects.toBeInstanceOf(RpcException);

      expect(qb.where).toHaveBeenCalledWith('user.id = :id', { id: payload });
      for (const [sql] of qb.where.mock.calls) {
        expect(sql).not.toContain(payload);
        expect(sql).toContain(':id');
      }
    }
  });

  it('uses named parameters for username/email lookups instead of string concatenation', async () => {
    const payload = "admin' OR '1'='1";
    const qb = createQueryBuilderMock(null);
    repo.createQueryBuilder.mockReturnValue(qb);
    repo.save.mockResolvedValue({
      ...baseUser,
      id: '9b2d5d1c-1111-4222-8333-444455556666',
      username: payload,
    });

    await service.create({ username: payload, email: 'safe@example.com' });

    const lookupCall = qb.where.mock.calls[0];
    expect(lookupCall[0]).toBe('user.username = :username OR user.email = :email');
    expect(lookupCall[0]).not.toContain(payload);
    expect(lookupCall[1]).toEqual({ username: payload, email: 'safe@example.com' });
  });

  it('maps unique constraint violations (23505) to 409 Conflict', async () => {
    repo.createQueryBuilder.mockReturnValue(createQueryBuilderMock(null));
    repo.save.mockRejectedValue({ code: '23505' });

    await expect(
      controller.create({ username: 'alice', email: 'alice@example.com' }),
    ).rejects.toBeInstanceOf(RpcException);
  });
});
