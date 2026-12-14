import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { Permissions } from '../authorization/decorators/permissions.decorator.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import { RolesService } from './roles.service.js';
import { Role } from './entities/role.entity.js';
import { Resources } from './enum/resources.enum.js';
import { Actions } from './enum/actions.enum.js';

@Controller('roles')
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Permissions({ resource: Resources.roles, actions: [Actions.CREATE] })
  @Post()
  create(@Body() createRoleDto: CreateRoleDto): Promise<Role> {
    return this.rolesService.create(createRoleDto);
  }

  @Permissions({ resource: Resources.roles, actions: [Actions.READ] })
  @Get()
  findAll(): Promise<Role[]> {
    return this.rolesService.findAll();
  }

  @Permissions({ resource:Resources.roles, actions: [Actions.READ] })
  @Get(':id')
  findOne(@Param('id') id: string): Promise<Role> {
    return this.rolesService.findOne(id);
  }

  @Permissions({ resource:Resources.roles, actions: [Actions.UPDATE] })
  @Patch(':id')
  update(@Param('id') id: string, @Body() updateRoleDto: UpdateRoleDto): Promise<Role> {
    return this.rolesService.update(id, updateRoleDto);
  }

  @Permissions({ resource:Resources.roles, actions: [Actions.DELETE] })
  @Delete(':id')
  remove(@Param('id') id: string): Promise<void> {
    return this.rolesService.remove(id);
  }
}
