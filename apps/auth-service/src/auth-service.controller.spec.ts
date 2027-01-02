import { getRepositoryToken } from '@nestjs/typeorm';
import { Test, TestingModule } from '@nestjs/testing';
import { RpcException } from '@nestjs/microservices';
import { AuthServiceController } from './auth-service.controller';
import { AuthServiceService } from './auth-service.service';
import { AccountEntity } from './entities/account.entity';

function createQueryBuilderMock(result: unknown) {
  const qb: Record<string, jest.Mock> = {};
  qb.where = jest.fn().mockReturnValue(qb);
  qb.andWhere = jest.fn().mockReturnValue(qb);
  qb.addSelect = jest.fn().mockReturnValue(qb);
  qb.getOne = jest.fn().mockResolvedValue(result);
  return qb;
}

describe('AuthServiceController', () => {
  let controller: AuthServiceController;
  let repo: Record<string, jest.Mock>;
  let storedAccount: AccountEntity | null;
  let loginQb: ReturnType<typeof createQueryBuilderMock>;

  beforeEach(async () => {
    storedAccount = null;
    loginQb = createQueryBuilderMock(null);

    repo = {
      findOne: jest.fn(async ({ where }) =>
        storedAccount && storedAccount.id === where.id ? storedAccount : null,
      ),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity: AccountEntity) => {
        storedAccount = {
          ...entity,
          id: entity.id ?? '3fa85f64-5717-4562-b3fc-2c963f66afa6',
          createdAt: entity.createdAt ?? new Date('2027-01-01T00:00:00.000Z'),
        };
        return storedAccount;
      }),
      createQueryBuilder: jest.fn((alias?: string) => {
        const qb = createQueryBuilderMock(null);
        qb.getOne = jest.fn(async () => {
          if (!storedAccount) {
            return null;
          }
          const params = qb.where.mock.calls[0]?.[1] ?? {};
          if (alias && params.username !== undefined) {
            return params.username === storedAccount.username ? storedAccount : null;
          }
          if (params.username !== undefined || params.email !== undefined) {
            return params.username === storedAccount.username ||
              params.email === storedAccount.email
              ? storedAccount
              : null;
          }
          return null;
        });
        return alias ? qb : loginQb;
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [AuthServiceController],
      providers: [
        AuthServiceService,
        { provide: getRepositoryToken(AccountEntity), useValue: repo },
      ],
    }).compile();

    controller = moduleRef.get(AuthServiceController);
  });

  it('should return "Hello from Auth Service!"', () => {
    expect(controller.getHello()).toBe('Hello from Auth Service!');
  });

  it('should hash passwords on register and authenticate via parameterized login', async () => {
    const registered = await controller.register({
      username: 'alice',
      email: 'alice@example.com',
      password: 'secret123',
    });

    expect(storedAccount?.passwordHash).toBeDefined();
    expect(storedAccount?.passwordHash).not.toBe('secret123');
    expect(storedAccount?.passwordHash).not.toContain('secret123');
    expect(registered.user).not.toHaveProperty('passwordHash');
    expect(registered.user).not.toHaveProperty('password');

    const validated = await controller.validate({ token: registered.accessToken });
    expect(validated).toEqual(registered.user);
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: registered.user.id } });

    const loggedIn = await controller.login({ username: 'alice', password: 'secret123' });
    expect(loggedIn.user).toEqual(registered.user);

    const lastQb = repo.createQueryBuilder.mock.results.at(-1)?.value;
    expect(lastQb.where).toHaveBeenCalledWith('account.username = :username', {
      username: 'alice',
    });
  });

  it('should reject wrong passwords with 401', async () => {
    await controller.register({
      username: 'alice',
      email: 'alice@example.com',
      password: 'secret123',
    });

    await expect(
      controller.login({ username: 'alice', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(RpcException);
  });

  it('should block SQL injection login bypass attempts using bound parameters', async () => {
    await controller.register({
      username: 'alice',
      email: 'alice@example.com',
      password: 'secret123',
    });

    const injections = [
      { username: "' OR '1'='1", password: 'anything' },
      { username: "alice' --", password: 'anything' },
      { username: 'alice', password: "' OR '1'='1" },
      { username: "admin' OR 1=1 --", password: "' OR 1=1 --" },
    ];

    for (const attempt of injections) {
      await expect(controller.login(attempt)).rejects.toMatchObject({
        getError: expect.any(Function),
      });

      try {
        await controller.login(attempt);
        throw new Error('Expected login to be rejected');
      } catch (error) {
        expect((error as RpcException).getError()).toMatchObject({
          statusCode: 401,
          message: 'Invalid credentials',
        });
      }
    }
  });

  it('passes raw injection strings only as bound parameters, never inside SQL text', async () => {
    const qb = createQueryBuilderMock(null);
    repo.createQueryBuilder.mockReturnValueOnce(qb);

    const maliciousUsername = "' OR '1'='1' --";
    await expect(
      controller.login({ username: maliciousUsername, password: 'pw' }),
    ).rejects.toBeInstanceOf(RpcException);

    expect(qb.where).toHaveBeenCalledWith('account.username = :username', {
      username: maliciousUsername,
    });
    expect(qb.where.mock.calls[0][0]).not.toContain(maliciousUsername);
    expect(qb.getOne).toHaveBeenCalled();
  });

  it('should reject invalid or expired tokens with 401', async () => {
    await expect(
      controller.validate({ token: '3fa85f64-5717-4562-b3fc-2c963f66afa6' }),
    ).rejects.toBeInstanceOf(RpcException);
  });

  it('revokes token on logout so validate rejects it afterwards', async () => {
    const { accessToken } = await controller.register({
      username: 'alice',
      email: 'alice@example.com',
      password: 'secret123',
    });

    await expect(controller.validate({ token: accessToken })).resolves.toMatchObject({
      username: 'alice',
    });

    expect(controller.logout({ token: accessToken })).toEqual({ loggedOut: true });
    await expect(controller.validate({ token: accessToken })).rejects.toBeInstanceOf(
      RpcException,
    );
    expect(controller.logout({ token: accessToken })).toEqual({ loggedOut: true });
  });
});
