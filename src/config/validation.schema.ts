import Joi from 'joi';

export const validationSchema = Joi.object({
  // Application Configuration
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3000),

  // Redis Configuration
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').optional(),
  REDIS_DB: Joi.number().default(0),

  // Rate Limiting Configuration
  RATE_LIMIT_ENABLED: Joi.boolean().default(true),
  RATE_LIMIT_TTL_SHORT: Joi.number().default(4),
  RATE_LIMIT_LIMIT_SHORT: Joi.number().default(3),
  RATE_LIMIT_BLOCK_DURATION_SHORT: Joi.number().default(600),
  RATE_LIMIT_TTL_MEDIUM: Joi.number().default(30),
  RATE_LIMIT_LIMIT_MEDIUM: Joi.number().default(10),
  RATE_LIMIT_TTL_LONG: Joi.number().default(60),
  RATE_LIMIT_LIMIT_LONG: Joi.number().default(20),
  RATE_LIMIT_ERROR_MESSAGE: Joi.string().default('Wow! Slow down.'),
});
