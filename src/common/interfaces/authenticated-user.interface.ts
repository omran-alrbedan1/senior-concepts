import { Role } from '../../authorization/enums/role.enum.js';
import { Permission } from '../../authorization/permissions/permission.interface.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
  isActive: boolean;
  permissions: Permission[];
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  jti?: string;
}

export interface RefreshJwtPayload {
  sub: string;
  sid: string;
  familyId: string;
  jti: string;
}
