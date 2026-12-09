import { registerAs } from '@nestjs/config';

export default registerAs('rateLimit', () => ({
  enabled: process.env.RATE_LIMIT_ENABLED === 'true',
  short: {
    ttl: Number(process.env.RATE_LIMIT_TTL_SHORT) || 4,
    limit: Number(process.env.RATE_LIMIT_LIMIT_SHORT) || 3,
    blockDuration: Number(process.env.RATE_LIMIT_BLOCK_DURATION_SHORT) || 600,
  },
  medium: {
    ttl: Number(process.env.RATE_LIMIT_TTL_MEDIUM) || 30,
    limit: Number(process.env.RATE_LIMIT_LIMIT_MEDIUM) || 10,
  },
  long: {
    ttl: Number(process.env.RATE_LIMIT_TTL_LONG) || 60,
    limit: Number(process.env.RATE_LIMIT_LIMIT_LONG) || 20,
  },
  errorMessage: process.env.RATE_LIMIT_ERROR_MESSAGE || 'Wow! Slow down.',
}));
