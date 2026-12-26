export interface AppConfig {
  env: string;
  port: number;
}

export interface DatabaseConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  ssl: boolean;
  synchronize: false;
  logging: boolean;
}

export interface BackupConfig {
  enabled: boolean;
  cron: string;
  timezone: string;
  directory: string;
  retentionDays: number;
  pgDumpPath: string;
  pgRestorePath: string;
  adminToken: string;
  maxConcurrent: number;
  restoreConfirmToken: string;
}

export interface Configuration {
  app: AppConfig;
  database: DatabaseConfig;
  backup: BackupConfig;
}

export default (): Configuration => ({
  app: {
    env: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 3100),
  },
  database: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5436),
    username: process.env.DB_USERNAME ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgres',
    database: process.env.DB_NAME ?? 'database_backup_db',
    ssl: process.env.DB_SSL === 'true',
    synchronize: false,
    logging: process.env.DB_LOGGING === 'true',
  },
  backup: {
    enabled: process.env.BACKUP_ENABLED !== 'false',
    cron: process.env.BACKUP_CRON ?? '0 2 * * *',
    timezone: process.env.BACKUP_TIMEZONE ?? 'UTC',
    directory: process.env.BACKUP_DIRECTORY ?? './backups',
    retentionDays: Number(process.env.BACKUP_RETENTION_DAYS ?? 14),
    pgDumpPath: process.env.BACKUP_PG_DUMP_PATH ?? 'pg_dump',
    pgRestorePath: process.env.BACKUP_PG_RESTORE_PATH ?? 'pg_restore',
    adminToken: process.env.BACKUP_ADMIN_TOKEN ?? '',
    maxConcurrent: Number(process.env.BACKUP_MAX_CONCURRENT ?? 1),
    restoreConfirmToken: process.env.BACKUP_RESTORE_CONFIRM_TOKEN ?? '',
  },
});
