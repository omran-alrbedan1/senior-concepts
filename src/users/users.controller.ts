import { Body, Controller, Param, Patch } from '@nestjs/common';
import { Permissions } from '../authorization/decorators/permissions.decorator.js';
import { UsersService } from './users.service.js';
import { UpdateUserRoleDto } from './dto/update-user-role.dto.js';
import { SafeUser } from './users.service.js';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Permissions({ resource: 'users', actions: ['update'] })
  @Patch(':id/role')
  updateRole(@Param('id') id: string, @Body() dto: UpdateUserRoleDto): Promise<SafeUser> {
    return this.usersService.updateRole(id, dto);
  }
}
