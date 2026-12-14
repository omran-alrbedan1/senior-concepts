import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../users/entities/user.entity.js';
import { Role as RoleEntity } from '../roles/entities/role.entity.js';
import { Role } from '../authorization/enums/role.enum.js';

const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? 'postgres',
  database: process.env.DB_NAME ?? 'senior_dev_auth',
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  entities: [User, RoleEntity],
  synchronize: true,
});

async function seed(): Promise<void> {
  await dataSource.initialize();
  const users = dataSource.getRepository(User);
  const roles = dataSource.getRepository(RoleEntity);

  let adminRole = await roles.findOne({ where: { name: 'admin' } });
  if (!adminRole) {
    adminRole = await roles.save(
      roles.create({
        name: 'admin',
        permissions: [{ resource: '*', actions: ['manage'] }],
      }),
    );
    console.log('Created DB role: admin');
  }

  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com').trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? 'Admin123456!';
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await users.findOne({ where: { email } });

  if (existing) {
    existing.role = Role.ADMIN;
    existing.roleEntity = adminRole;
    existing.isActive = true;
    existing.emailVerified = true;
    await users.save(existing);
    console.log(`Admin user updated: ${email}`);
  } else {
    await users.save(
      users.create({
        email,
        passwordHash,
        role: Role.ADMIN,
        roleEntity: adminRole,
        isActive: true,
        emailVerified: true,
      }),
    );
    console.log(`Admin user created: ${email}`);
  }

  await dataSource.destroy();
}

seed().catch((error: unknown) => {
  console.error('Seed failed:', error);
  process.exit(1);
});
