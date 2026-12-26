import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

export const TenantId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<Request>();
    if (!request.tenantId) {
      throw new Error('TenantId missing: TenantsMiddleware did not run');
    }
    return request.tenantId;
  },
);
