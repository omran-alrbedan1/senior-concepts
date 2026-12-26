import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3100),
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().port().default(5436),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  DB_SYNC: Joi.boolean().valid(false).default(false),
  DB_LOGGING: Joi.boolean().default(false),

  BACKUP_ENABLED: Joi.boolean().default(true),
  BACKUP_CRON: Joi.string().default('0 2 * * *'),
  BACKUP_TIMEZONE: Joi.string().default('UTC'),
  BACKUP_DIRECTORY: Joi.string().default('./backups'),
  BACKUP_RETENTION_DAYS: Joi.number().integer().min(1).max(3650).default(14),
  BACKUP_PG_DUMP_PATH: Joi.string().allow('').default('pg_dump'),
  BACKUP_PG_RESTORE_PATH: Joi.string().allow('').default('pg_restore'),
  BACKUP_ADMIN_TOKEN: Joi.string().allow('').default(''),
  BACKUP_MAX_CONCURRENT: Joi.number().integer().min(1).max(1).default(1),
  BACKUP_RESTORE_CONFIRM_TOKEN: Joi.string().allow('').default(''),
  LOG_LEVEL: Joi.string()
    .valid('error', 'warn', 'info', 'debug')
    .default('info'),

  SENTRY_ENABLED: Joi.boolean().default(false),
  SENTRY_DSN: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .allow('')
    .default(''),
  SENTRY_ENVIRONMENT: Joi.string()
    .min(1)
    .max(64)
    .pattern(/^[^\s/]+$/)
    .invalid('None')
    .default(Joi.ref('NODE_ENV')),
  SENTRY_RELEASE: Joi.string().max(200).allow('').default(''),
  SENTRY_TRACES_SAMPLE_RATE: Joi.number().min(0).max(1).default(0.1),
  SENTRY_PROFILES_SAMPLE_RATE: Joi.number().min(0).max(1).default(0),
  SENTRY_PROFILE_LIFECYCLE: Joi.string().valid('trace', 'manual').default('trace'),
  SENTRY_DEBUG: Joi.boolean().default(false),
  MONITORING_EXAMPLES_ENABLED: Joi.boolean().default(true),
});
