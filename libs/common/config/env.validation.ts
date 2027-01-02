import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  API_GATEWAY_PORT: Joi.number().port().default(3000),

  CORS_ORIGINS: Joi.string().allow('').optional(),

  COOKIE_SAMESITE: Joi.string()
    .lowercase()
    .valid('strict', 'lax', 'none')
    .default('strict'),
  COOKIE_SECURE: Joi.boolean().optional(),
  COOKIE_MAX_AGE_MS: Joi.number().integer().min(1000).default(3600000),

  AUTH_SERVICE_HOST: Joi.string().default('127.0.0.1'),
  AUTH_SERVICE_PORT: Joi.number().port().default(3001),

  USERS_SERVICE_HOST: Joi.string().default('127.0.0.1'),
  USERS_SERVICE_PORT: Joi.number().port().default(3002),

  AUTH_DB_HOST: Joi.string().default('127.0.0.1'),
  AUTH_DB_PORT: Joi.number().port().default(5437),
  AUTH_DB_USERNAME: Joi.string().default('postgres'),
  AUTH_DB_PASSWORD: Joi.string().default('postgres'),
  AUTH_DB_NAME: Joi.string().default('auth_db'),

  USERS_DB_HOST: Joi.string().default('127.0.0.1'),
  USERS_DB_PORT: Joi.number().port().default(5437),
  USERS_DB_USERNAME: Joi.string().default('postgres'),
  USERS_DB_PASSWORD: Joi.string().default('postgres'),
  USERS_DB_NAME: Joi.string().default('users_db'),
}).unknown(true);