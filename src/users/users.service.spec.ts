import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { UsersService } from './users.service.js';
import { User } from './entities/user.entity.js';
import { Role as RoleEntity } from '../roles/entities/role.entity.js';
import { Role } from '../authorization/enums/role.enum.js';

describe('UsersService', () => {
  let service: UsersService;

  const usersRepository = {
    create: vi.fn((user: Partial<User>) => user),
    save: vi.fn((user: User) => Promise.resolve({ id: 'u1', ...user })),
    findOne: vi.fn(),
    createQueryBuilder: vi.fn(),
    increment: vi.fn(),
    update: vi.fn(),
  };

  const rolesRepository = {
    findOne: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: usersRepository },
        { provide: getRepositoryToken(RoleEntity), useValue: rolesRepository },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('getPermissions', () => {
    it('returns DB role permissions when present', () => {
      const user = {
        role: Role.USER,
        roleEntity: {
          permissions: [{ resource: 'products', actions: ['read', 'create'] }],
        },
      } as User;

      expect(service.getPermissions(user)).toEqual([
        { resource: 'products', actions: ['read', 'create'] },
      ]);
    });

    it('falls back to static map when role has empty permissions', () => {
      const user = {
        role: Role.USER,
        roleEntity: { permissions: [] },
      } as User;

      const result = service.getPermissions(user);
      expect(result).toContainEqual({ resource: 'products', actions: ['read'] });
    });

    it('falls back to static map when no roleEntity assigned', () => {
      const user = { role: Role.ADMIN } as User;

      expect(service.getPermissions(user)).toEqual([
        { resource: '*', actions: ['manage'] },
      ]);
    });

    it('returns empty array for unknown role', () => {
      const user = { role: 'UNKNOWN' as Role } as User;

      expect(service.getPermissions(user)).toEqual([]);
    });
  });

  describe('create', () => {
    it('auto-assigns the default "user" DB role when roleId not provided', async () => {
      rolesRepository.findOne.mockResolvedValue({ id: 'role-user-1', name: 'user' });

      await service.create({ email: 'a@b.com', passwordHash: 'hash' });

      expect(usersRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          roleEntity: expect.objectContaining({ id: 'role-user-1' }),
        }),
      );
    });

    it('uses explicit roleId when provided', async () => {
      await service.create({
        email: 'a@b.com',
        passwordHash: 'hash',
        roleId: 'role-custom-1',
      });

      expect(rolesRepository.findOne).not.toHaveBeenCalled();
      expect(usersRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          roleEntity: expect.objectContaining({ id: 'role-custom-1' }),
        }),
      );
    });
  });
});
