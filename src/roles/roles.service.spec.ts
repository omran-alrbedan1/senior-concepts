import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { vi } from 'vitest';
import { RolesService } from './roles.service.js';
import { Role } from './entities/role.entity.js';

describe('RolesService', () => {
  let service: RolesService;

  const repository = {
    create: vi.fn((role: Partial<Role>) => role),
    save: vi.fn((role: Role) => Promise.resolve({ id: '1', ...role })),
    findOne: vi.fn(),
    find: vi.fn(),
    delete: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RolesService,
        { provide: getRepositoryToken(Role), useValue: repository },
      ],
    }).compile();

    service = module.get<RolesService>(RolesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a role with normalized name', async () => {
    repository.findOne.mockResolvedValue(null);
    const role = await service.create({
      name: '  Moderator ',
      permissions: [{ resource: 'users', actions: ['read'] }],
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'moderator' }),
    );
    expect(role.name).toBe('moderator');
  });

  it('rejects duplicate role names', async () => {
    repository.findOne.mockResolvedValue({ id: '1', name: 'admin' });
    await expect(
      service.create({ name: 'admin', permissions: [] }),
    ).rejects.toThrow('already exists');
  });
});
