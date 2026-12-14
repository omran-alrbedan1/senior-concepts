import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthorizationGuard } from './authorization.guard.js';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator.js';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { Role } from '../enums/role.enum.js';
import { Permission } from '../permissions/permission.interface.js';

describe('AuthorizationGuard', () => {
  const reflector = { getAllAndOverride: vi.fn() };
  const usersService = {
    findActiveById: vi.fn(),
    getPermissions: vi.fn(),
  };
  const guard = new AuthorizationGuard(reflector as never, usersService as never);

  const context = (user?: unknown) =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as never;

  const userWith = (role = Role.USER) => ({ id: 'u1', role }) as never;

  const requirePermissions = (perms: Permission[]) =>
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === PERMISSIONS_KEY ? perms : undefined,
    );

  const grant = (permissions: Permission[]) => {
    usersService.findActiveById.mockResolvedValue({ id: 'u1' });
    usersService.getPermissions.mockReturnValue(permissions);
  };

  beforeEach(() => {
    reflector.getAllAndOverride.mockReset();
    usersService.findActiveById.mockReset();
    usersService.getPermissions.mockReset();
  });

  it('allows when nothing is required', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(await guard.canActivate(context())).toBe(true);
  });

  it('denies when permissions required but no user', async () => {
    requirePermissions([{ resource: 'users', actions: ['read'] }]);
    expect(await guard.canActivate(context())).toBe(false);
  });

  it('denies when user no longer exists', async () => {
    requirePermissions([{ resource: 'users', actions: ['read'] }]);
    usersService.findActiveById.mockResolvedValue(null);
    expect(await guard.canActivate(context(userWith()))).toBe(false);
  });

  it('allows exact resource + action match', async () => {
    requirePermissions([{ resource: 'users', actions: ['read'] }]);
    grant([{ resource: 'users', actions: ['read', 'update'] }]);
    expect(await guard.canActivate(context(userWith()))).toBe(true);
  });

  it('denies missing action', async () => {
    requirePermissions([{ resource: 'users', actions: ['delete'] }]);
    grant([{ resource: 'users', actions: ['read'] }]);
    expect(await guard.canActivate(context(userWith()))).toBe(false);
  });

  it('manage action grants everything on the resource', async () => {
    requirePermissions([{ resource: 'users', actions: ['delete'] }]);
    grant([{ resource: 'users', actions: ['manage'] }]);
    expect(await guard.canActivate(context(userWith()))).toBe(true);
  });

  it('wildcard resource grants everything', async () => {
    requirePermissions([{ resource: 'settings', actions: ['create'] }]);
    grant([{ resource: '*', actions: ['manage'] }]);
    expect(await guard.canActivate(context(userWith()))).toBe(true);
  });

  it('enforces roles metadata', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === ROLES_KEY ? [Role.ADMIN] : undefined,
    );
    expect(await guard.canActivate(context(userWith(Role.USER)))).toBe(false);
    expect(await guard.canActivate(context(userWith(Role.ADMIN)))).toBe(true);
  });

  it('enforces roles AND permissions together', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === ROLES_KEY ? [Role.ADMIN] : [{ resource: 'users', actions: ['delete'] }],
    );
    grant([{ resource: 'users', actions: ['delete'] }]);
    expect(await guard.canActivate(context(userWith(Role.ADMIN)))).toBe(true);
    expect(await guard.canActivate(context(userWith(Role.USER)))).toBe(false);
  });
});
