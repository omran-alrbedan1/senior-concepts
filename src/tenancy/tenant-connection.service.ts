import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityTarget, ObjectLiteral, Repository } from 'typeorm';
import { Tenant } from './entities/tenant.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { TenantUser } from '../users/entities/tenant-user.entity.js';
import { TenantSecret } from '../auth/entities/tenant-secret.entity.js';

const TENANT_ENTITIES = [Product, TenantUser, TenantSecret];

@Injectable()
export class TenantConnectionService implements OnModuleDestroy {
  private readonly connections = new Map<string, DataSource>();

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(Tenant) private readonly tenantsRepository: Repository<Tenant>,
  ) {}

  async getTenantDataSource(tenantId: string): Promise<DataSource> {
    const cached = this.connections.get(tenantId);
    if (cached?.isInitialized) {
      return cached;
    }

    const tenant = await this.tenantsRepository.findOne({
      where: { tenantId, isActive: true },
    });
    if (!tenant) {
      throw new Error(`Tenant does not exist: ${tenantId}`);
    }

    const dataSource = this.buildDataSource(tenant.dbName);
    await dataSource.initialize();
    this.connections.set(tenantId, dataSource);
    return dataSource;
  }

  private buildDataSource(dbName: string): DataSource {
    return new DataSource({
      type: 'postgres',
      host: this.configService.getOrThrow<string>('database.host'),
      port: this.configService.getOrThrow<number>('database.port'),
      username: this.configService.getOrThrow<string>('database.username'),
      password: this.configService.getOrThrow<string>('database.password'),
      database: dbName,
      entities: TENANT_ENTITIES,
      synchronize: true,
      logging: false,
    });
  }

  async getTenantRepository<T extends ObjectLiteral>(
    entity: EntityTarget<T>,
    tenantId: string,
  ): Promise<Repository<T>> {
    const dataSource = await this.getTenantDataSource(tenantId);
    return dataSource.getRepository(entity);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(
      [...this.connections.values()].map((connection) =>
        connection.isInitialized ? connection.destroy() : Promise.resolve(),
      ),
    );
    this.connections.clear();
  }
}
