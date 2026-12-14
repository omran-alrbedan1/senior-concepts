import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsString, MaxLength, ValidateNested } from 'class-validator';
import { ACTIONS, Action } from '../../authorization/permissions/permission.interface.js';

export class RolePermissionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  resource: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsIn(ACTIONS, { each: true })
  actions: Action[];
}

export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RolePermissionDto)
  permissions: RolePermissionDto[];
}
