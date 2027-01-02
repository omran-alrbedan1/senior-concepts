import { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3001',
  'http://localhost:4200',
];

function parseAllowedOrigins(rawOrigins?: string): string[] {
  const entries = (rawOrigins ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const origins = entries.map((entry) => {
    if (entry.includes('*')) {
      throw new Error(
        `Invalid CORS origin "${entry}" in CORS_ORIGINS: wildcards are not allowed. List explicit origins (required when credentials are enabled).`,
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(
        `Invalid CORS origin "${entry}" in CORS_ORIGINS. Expected a full origin like https://app.example.com.`,
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `Invalid CORS origin "${entry}" in CORS_ORIGINS: only http:// and https:// are allowed.`,
      );
    }

    return parsed.origin;
  });

  return Array.from(new Set(origins));
}

export function getAllowedOrigins(
  nodeEnv = 'development',
  corsOrigins?: string,
): string[] {
  const isProduction = nodeEnv === 'production';
  let allowedOrigins = parseAllowedOrigins(corsOrigins);

  if (isProduction && allowedOrigins.length === 0) {
    throw new Error(
      'CORS_ORIGINS must be set in production to a comma-separated list of allowed origins (e.g. https://app.example.com,https://admin.example.com).',
    );
  }

  if (!isProduction && allowedOrigins.length === 0) {
    allowedOrigins = DEFAULT_DEV_CORS_ORIGINS;
  }

  return allowedOrigins;
}

export function buildCorsOptions(
  nodeEnv = 'development',
  corsOrigins?: string,
): CorsOptions {
  const isProduction = nodeEnv === 'production';
  const allowedSet = new Set(getAllowedOrigins(nodeEnv, corsOrigins));

  return {
    origin: (requestOrigin, callback) => {
      if (!requestOrigin) {
        callback(null, true);
        return;
      }
      callback(null, allowedSet.has(requestOrigin));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Origin',
      'X-Requested-With',
    ],
    exposedHeaders: ['Content-Length', 'Content-Type'],
    optionsSuccessStatus: 204,
    ...(isProduction ? { maxAge: 600 } : {}),
  };
}
