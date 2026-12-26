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

export interface Configuration {
  app: AppConfig;
  database: DatabaseConfig;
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
    database: process.env.DB_NAME ?? 'database_indexing_db',
    ssl: process.env.DB_SSL === 'true',
    synchronize: false,
    logging: process.env.DB_LOGGING === 'true',
  },
});
