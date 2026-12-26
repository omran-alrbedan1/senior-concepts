import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';
import configuration from '../config/configuration';
import { BackupHistory } from '../backup/entities/backup-history.entity';
import { CreateBackupHistory1700000000005 } from './migrations/1700000000005-CreateBackupHistory';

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
  entities: [BackupHistory],
  migrations: [CreateBackupHistory1700000000005],
});
