import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiGatewayService } from '../api-gateway.service';
import { CookieRequest, extractTokenFromRequest } from './cookie.config';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly apiGatewayService: ApiGatewayService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<CookieRequest>();
    const token = extractTokenFromRequest(req);

    if (!token) {
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Authentication cookie or Bearer token is required',
        error: 'Unauthorized',
      });
    }

    const user = await this.apiGatewayService.validate(token);
    req.user = user;
    req.authToken = token;
    return true;
  }
}
