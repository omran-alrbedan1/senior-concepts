import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { randomBytes } from 'node:crypto';
import { Tenant } from './entities/tenant.entity.js';
import { AuthService } from '../auth/auth.service.js';
import { UsersService } from '../users/users.service.js';
import { CreateCompanyDto } from './dto/create-company.dto.js';

@Injectable()
export class TenantsService {
  constructor(
    @InjectRepository(Tenant) private readonly tenantsRepository: Repository<Tenant>,
    private readonly dataSource: DataSource,
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
  ) {}

  async createCompany(dto: CreateCompanyDto): Promise<Tenant> {
    const tenantId = randomBytes(9).toString('base64url');
    const dbName = `tenant_${tenantId}`;

    const existing = await this.tenantsRepository.findOne({ where: { tenantId } });
    if (existing) {
      throw new ConflictException('Tenant already exists');
    }

    await this.dataSource.query(`CREATE DATABASE "${dbName}"`);

    const tenant = this.tenantsRepository.create({
      tenantId,
      companyName: dto.companyName.trim(),
      dbName,
      isActive: true,
    });
    const saved = await this.tenantsRepository.save(tenant);

    await this.authService.createSecretKeyForNewTenant(tenantId);
    await this.usersService.createUser(tenantId, dto.user);

    return saved;
  }

  async getTenantById(tenantId: string): Promise<Tenant | null> {
    return this.tenantsRepository.findOne({ where: { tenantId, isActive: true } });
  }

  async findAll(): Promise<Tenant[]> {
    return this.tenantsRepository.find({ order: { createdAt: 'DESC' } });
  }

}
