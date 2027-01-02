import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getAllowedOrigins } from '../config/cors.config';
import { CookieRequest } from './cookie.config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function singleHeader(value?: string | string[]): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<CookieRequest & { get?: (name: string) => string | undefined }>();
    const method = (req.method ?? 'GET').toUpperCase();

    if (SAFE_METHODS.has(method)) {
      return true;
    }

    const fetchSite = singleHeader(req.headers?.['sec-fetch-site'])?.toLowerCase();
    const origin = singleHeader(req.headers?.origin)?.toLowerCase();

    const nodeEnv = this.config.get<string>('NODE_ENV', 'development');
    const corsOrigins = this.config.get<string>('CORS_ORIGINS');
    const allowedOrigins = new Set(getAllowedOrigins(nodeEnv, corsOrigins).map((o) => o.toLowerCase()));

    const host =
      req.get?.('host') ?? singleHeader(req.headers?.host) ?? 'localhost:3000';
    const protocol = req.protocol ?? 'http';
    const selfOrigin = `${protocol}://${host}`.toLowerCase();

    const originAllowed =
      !origin || origin === selfOrigin || allowedOrigins.has(origin);

    if (fetchSite === 'cross-site' || !originAllowed) {
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Cross-site request forbidden (CSRF protection)',
        error: 'Forbidden',
      });
    }

    return true;
  }
}
