import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { Role } from '../enums/role.enum.js';
import { Permission } from '../permissions/permission.interface.js';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { UsersService } from '../../users/users.service.js';

@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const cls = context.getClass();

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      handler,
      cls,
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<Permission[]>(
      PERMISSIONS_KEY,
      [handler, cls],
    );

    const rolesRequired = requiredRoles?.length > 0;
    const permissionsRequired = requiredPermissions?.length > 0;

    if (!rolesRequired && !permissionsRequired) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user) {
      return false;
    }

    if (rolesRequired && !requiredRoles.includes(user.role)) {
      return false;
    }

    if (permissionsRequired) {
      const dbUser = await this.usersService.findActiveById(user.id);
      if (!dbUser) {
        return false;
      }
      const permissions = this.usersService.getPermissions(dbUser);
      return requiredPermissions.every((req) =>
        permissions.some((grant) => this.grantCovers(grant, req)),
      );
    }

    return true;
  }

  private grantCovers(grant: Permission, req: Permission): boolean {
    const resourceOk =
      grant.resource === '*' || req.resource === '*' || grant.resource === req.resource;
    if (!resourceOk) {
      return false;
    }
    if (grant.actions.includes('manage')) {
      return true;
    }
    return req.actions.every((action) => grant.actions.includes(action));
  }
}
