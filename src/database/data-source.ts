import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import configuration from '../config/configuration';
import { Order } from '../orders/entities/order.entity';
import { User } from '../users/entities/user.entity';
import { CreateSchema1700000000001 } from './migrations/1700000000001-CreateSchema';
import { CreateProductionIndexes1700000000002 } from './migrations/1700000000002-CreateProductionIndexes';
import { CreateExperimentalIndexes1700000000003 } from './migrations/1700000000003-CreateExperimentalIndexes';
import { CreatePartialIndexConcurrently1700000000004 } from './migrations/1700000000004-CreatePartialIndexConcurrently';

loadEnv({ path: `.env.${process.env.NODE_ENV ?? 'development'}` });
loadEnv({ path: '.env' });

const { database } = configuration();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: database.host,
  port: database.port,
  username: database.username,
  password: database.password,
  database: database.database,
  ssl: database.ssl ? { rejectUnauthorized: false } : false,
  synchronize: false,
  logging: database.logging,
  migrationsTransactionMode: 'none',
  entities: [User, Order],
  migrations: [
    CreateSchema1700000000001,
    CreateProductionIndexes1700000000002,
    CreateExperimentalIndexes1700000000003,
    CreatePartialIndexConcurrently1700000000004,
  ],
});
