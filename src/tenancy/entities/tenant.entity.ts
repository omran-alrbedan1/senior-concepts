import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('tenants')
export class Tenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_tenants_tenant_id', { unique: true })
  @Column({ type: 'varchar', length: 64, unique: true, name: 'tenant_id' })
  tenantId: string;

  @Column({ type: 'varchar', length: 200, name: 'company_name' })
  companyName: string;

  @Column({ type: 'varchar', length: 128, name: 'db_name' })
  dbName: string;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
