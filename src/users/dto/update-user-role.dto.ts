import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { Role } from '../../authorization/enums/role.enum.js';

export class UpdateUserRoleDto {
  @IsOptional()
  @IsUUID()
  roleId?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}
