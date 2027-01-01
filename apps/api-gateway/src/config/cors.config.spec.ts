import { CustomOrigin, CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { buildCorsOptions, DEFAULT_DEV_CORS_ORIGINS } from './cors.config';

function isOriginAllowed(options: CorsOptions, origin?: string): boolean {
  let allowed: boolean | undefined;
  (options.origin as CustomOrigin)(origin, (err, allow) => {
    if (err) {
      throw err;
    }
    allowed = Boolean(allow);
  });
  return allowed ?? false;
}

describe('buildCorsOptions', () => {
  describe('development', () => {
    it('allows default local dev origins when CORS_ORIGINS is not set', () => {
      const options = buildCorsOptions('development', undefined);

      for (const origin of DEFAULT_DEV_CORS_ORIGINS) {
        expect(isOriginAllowed(options, origin)).toBe(true);
      }
    });

    it('rejects origins not in the allowlist', () => {
      const options = buildCorsOptions('development', 'http://localhost:5173');

      expect(isOriginAllowed(options, 'http://localhost:5173')).toBe(true);
      expect(isOriginAllowed(options, 'https://evil.example.com')).toBe(false);
    });

    it('allows non-browser requests without an Origin header', () => {
      const options = buildCorsOptions('development');

      expect(isOriginAllowed(options, undefined)).toBe(true);
    });

    it('trims, normalizes trailing slashes, and deduplicates CORS_ORIGINS entries', () => {
      const options = buildCorsOptions(
        'development',
        ' https://app.example.com/ , https://app.example.com ,http://localhost:8080 ',
      );

      expect(isOriginAllowed(options, 'https://app.example.com')).toBe(true);
      expect(isOriginAllowed(options, 'http://localhost:8080')).toBe(true);
      expect(isOriginAllowed(options, 'https://app.example.com.evil.com')).toBe(false);
    });

    it('sets credentials, methods, headers, and preflight status', () => {
      const options = buildCorsOptions('development');

      expect(options.credentials).toBe(true);
      expect(options.optionsSuccessStatus).toBe(204);
      expect(options.methods).toEqual(
        expect.arrayContaining(['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']),
      );
      expect(options.allowedHeaders).toEqual(
        expect.arrayContaining(['Content-Type', 'Authorization']),
      );
    });
  });

  describe('production', () => {
    it('throws when CORS_ORIGINS is missing or empty', () => {
      expect(() => buildCorsOptions('production', undefined)).toThrow(
        /CORS_ORIGINS must be set in production/,
      );
      expect(() => buildCorsOptions('production', '  ')).toThrow(
        /CORS_ORIGINS must be set in production/,
      );
    });

    it('throws when CORS_ORIGINS contains a wildcard', () => {
      expect(() => buildCorsOptions('production', '*')).toThrow(/wildcards are not allowed/);
      expect(() => buildCorsOptions('development', 'https://*.example.com')).toThrow(
        /wildcards are not allowed/,
      );
    });

    it('throws on malformed or non-http origins', () => {
      expect(() => buildCorsOptions('production', 'not-a-url')).toThrow(/Invalid CORS origin/);
      expect(() => buildCorsOptions('production', 'ftp://app.example.com')).toThrow(
        /only http:\/\/ and https:\/\//,
      );
    });

    it('allows only explicitly configured production origins', () => {
      const options = buildCorsOptions(
        'production',
        'https://app.example.com,https://admin.example.com',
      );

      expect(isOriginAllowed(options, 'https://app.example.com')).toBe(true);
      expect(isOriginAllowed(options, 'https://admin.example.com')).toBe(true);
      expect(isOriginAllowed(options, 'http://localhost:5173')).toBe(false);
      expect(isOriginAllowed(options, 'https://evil.example.com')).toBe(false);
      expect(isOriginAllowed(options, undefined)).toBe(true);
      expect(options.maxAge).toBe(600);
    });
  });
});
