import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { AuthService } from '../auth/auth.service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userInfo?: { id: string };
    }
  }
}

@Injectable()
export class TenantAuthenticationGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();

    if (!request.tenantId) {
      throw new UnauthorizedException('Missing tenant id');
    }

    const token = this.extractTokenFromHeader(request);
    if (!token) {
      throw new UnauthorizedException('Missing access token');
    }

    const userId = await this.checkTokenValidity(token, request.tenantId);
    request.userInfo = { id: userId };
    return true;
  }

  private async checkTokenValidity(token: string, tenantId: string): Promise<string> {
    try {
      const secret = await this.authService.fetchAccessTokenSecretSigningKey(tenantId);
      const payload = await this.jwtService.verify<{ userId: string }>(token, { secret });
      return payload.userId;
    } catch {
      throw new UnauthorizedException();
    }
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
