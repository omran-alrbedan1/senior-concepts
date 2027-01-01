import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  API_GATEWAY_PORT: Joi.number().port().default(3000),

  CORS_ORIGINS: Joi.string().allow('').optional(),

  AUTH_SERVICE_HOST: Joi.string().default('127.0.0.1'),
  AUTH_SERVICE_PORT: Joi.number().port().default(3001),

  USERS_SERVICE_HOST: Joi.string().default('127.0.0.1'),
  USERS_SERVICE_PORT: Joi.number().port().default(3002),
}).unknown(true);