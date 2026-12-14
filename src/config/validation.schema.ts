import Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(3000),
  APP_URL: Joi.string().uri().default('http://localhost:3000'),

  DB_HOST: Joi.string().hostname().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().allow('').required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  DB_SYNC: Joi.boolean().default(false),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_SECRET: Joi.string().min(32).disallow(Joi.ref('JWT_ACCESS_SECRET')).required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  PASSWORD_RESET_TOKEN_EXPIRES_IN_MINUTES: Joi.number().integer().min(5).max(60).default(15),
  EMAIL_VERIFICATION_TOKEN_EXPIRES_IN_MINUTES: Joi.number().integer().min(5).max(1440).default(60),
  BCRYPT_SALT_ROUNDS: Joi.number().integer().min(10).max(14).default(12),
  PASSWORD_MIN_LENGTH: Joi.number().integer().min(8).max(128).default(12),
  PASSWORD_BREACH_CHECK_ENABLED: Joi.boolean().default(true),
  LOGIN_MAX_FAILED_ATTEMPTS: Joi.number().integer().min(3).max(100).default(5),
  LOGIN_LOCKOUT_MINUTES: Joi.number().integer().min(1).max(1440).default(15),

  SMTP_HOST: Joi.string().hostname().optional(),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().optional(),
  SMTP_PASSWORD: Joi.string().allow('').optional(),
  MAIL_FROM: Joi.string().email().default('noreply@example.com'),
});
