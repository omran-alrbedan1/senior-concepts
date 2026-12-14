import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { User } from './entities/user.entity.js';
import { Role } from '../authorization/enums/role.enum.js';
import { Role as RoleEntity } from '../roles/entities/role.entity.js';
import { Permission } from '../authorization/permissions/permission.interface.js';
import { ROLE_PERMISSIONS } from '../authorization/permissions/role-permissions.js';
import { UpdateUserRoleDto } from './dto/update-user-role.dto.js';

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  role?: Role;
  roleId?: string;
}

export interface SafeUser {
  id: string;
  email: string;
  role: Role;
  roleId?: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
    @InjectRepository(RoleEntity) private readonly rolesRepository: Repository<RoleEntity>,
  ) {}

  normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  toSafeUser(user: User): SafeUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      roleId: user.roleId,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async create(input: CreateUserInput): Promise<User> {
    const email = this.normalizeEmail(input.email);
    const roleEntity = input.roleId
      ? ({ id: input.roleId } as RoleEntity)
      : await this.findDefaultRole();
    const entity = this.usersRepository.create({
      email,
      passwordHash: input.passwordHash,
      role: input.role ?? Role.USER,
      roleEntity,
      isActive: true,
    });
    try {
      return await this.usersRepository.save(entity);
    } catch (error: unknown) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email: this.normalizeEmail(email) } });
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email: this.normalizeEmail(email) })
      .getOne();
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async findByIdWithPassword(id: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id })
      .getOne();
  }

  async findActiveById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { id, isActive: true },
      relations: { roleEntity: true },
    });
  }

  async getSafeById(id: string): Promise<SafeUser> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.toSafeUser(user);
  }

  async updatePasswordHash(userId: string, passwordHash: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(User) : this.usersRepository;
    const result = await repo.update({ id: userId }, { passwordHash });
    if (!result.affected) {
      throw new NotFoundException('User not found');
    }
  }

  async registerFailedLoginAttempt(userId: string, lockedUntil: Date | null): Promise<void> {
    await this.usersRepository.increment({ id: userId }, 'failedLoginAttempts', 1);
    if (lockedUntil) {
      await this.usersRepository.update({ id: userId }, { lockedUntil });
    }
  }

  async resetLoginAttempts(userId: string): Promise<void> {
    await this.usersRepository.update(
      { id: userId },
      { failedLoginAttempts: 0, lockedUntil: null },
    );
  }

  async markEmailVerified(userId: string, manager?: EntityManager): Promise<void> {
    const repo = manager ? manager.getRepository(User) : this.usersRepository;
    await repo.update({ id: userId }, { emailVerified: true });
  }

  async updateRole(id: string, dto: UpdateUserRoleDto): Promise<SafeUser> {
    if (!dto.roleId && !dto.role) {
      throw new BadRequestException('Provide roleId or role');
    }
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (dto.roleId) {
      const role = await this.rolesRepository.findOne({
        where: { id: dto.roleId, isActive: true },
      });
      if (!role) {
        throw new NotFoundException('Role not found');
      }
      user.roleEntity = role;
      user.roleId = role.id;
    }
    if (dto.role) {
      user.role = dto.role;
    }
    await this.usersRepository.save(user);
    return this.toSafeUser(user);
  }

  getPermissions(user: User): Permission[] {
    if (user.roleEntity?.permissions?.length) {
      return user.roleEntity.permissions;
    }
    return ROLE_PERMISSIONS[user.role] ?? [];
  }

  private async findDefaultRole(): Promise<RoleEntity | undefined> {
    return (
      (await this.rolesRepository.findOne({
        where: { name: 'user', isActive: true },
      })) ?? undefined
    );
  }

  private isUniqueViolation(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
  }
}
