import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from './entities/role.entity.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';

@Injectable()
export class RolesService {
  constructor(@InjectRepository(Role) private readonly rolesRepository: Repository<Role>) {}

  async create(dto: CreateRoleDto): Promise<Role> {
    const name = dto.name.trim().toLowerCase();
    const existing = await this.rolesRepository.findOne({ where: { name } });
    if (existing) {
      throw new ConflictException('A role with this name already exists');
    }
    const role = this.rolesRepository.create({ name, permissions: dto.permissions });
    return this.rolesRepository.save(role);
  }

  async findAll(): Promise<Role[]> {
    return this.rolesRepository.find({ order: { name: 'ASC' } });
  }

  async findOne(id: string): Promise<Role> {
    const role = await this.rolesRepository.findOne({ where: { id } });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return role;
  }

  async update(id: string, dto: UpdateRoleDto): Promise<Role> {
    const role = await this.findOne(id);
    if (dto.name) {
      const name = dto.name.trim().toLowerCase();
      const existing = await this.rolesRepository.findOne({ where: { name } });
      if (existing && existing.id !== id) {
        throw new ConflictException('A role with this name already exists');
      }
      role.name = name;
    }
    if (dto.permissions) {
      role.permissions = dto.permissions;
    }
    return this.rolesRepository.save(role);
  }

  async remove(id: string): Promise<void> {
    const result = await this.rolesRepository.delete(id);
    if (!result.affected) {
      throw new NotFoundException('Role not found');
    }
  }
}
