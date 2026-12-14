import { Role } from '../enums/role.enum.js';
import { Permission } from './permission.interface.js';

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  [Role.ADMIN]: [{ resource: '*', actions: ['manage'] }],
  [Role.USER]: [
    { resource: 'users', actions: ['read'] },
    { resource: 'profile', actions: ['read', 'update'] },
    { resource: 'products', actions: ['read'] },
  ],
};
