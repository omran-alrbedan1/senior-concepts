import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { CreateUserDto, UpdateUserDto, USERS_PATTERNS } from '@app/common';
import { UsersServiceService } from './users-service.service';

@Controller()
export class UsersServiceController {
  constructor(private readonly usersServiceService: UsersServiceService) {}

  @MessagePattern(USERS_PATTERNS.HELLO)
  getHello(): string {
    return this.usersServiceService.getHello();
  }

  @MessagePattern(USERS_PATTERNS.FIND_ALL)
  findAll() {
    return this.usersServiceService.findAll();
  }

  @MessagePattern(USERS_PATTERNS.FIND_ONE)
  findOne(@Payload() id: string) {
    return this.usersServiceService.findOne(id);
  }

  @MessagePattern(USERS_PATTERNS.CREATE)
  create(@Payload() dto: CreateUserDto) {
    return this.usersServiceService.create(dto);
  }

  @MessagePattern(USERS_PATTERNS.UPDATE)
  update(@Payload() payload: { id: string; dto: UpdateUserDto }) {
    return this.usersServiceService.update(payload.id, payload.dto);
  }

  @MessagePattern(USERS_PATTERNS.REMOVE)
  remove(@Payload() id: string) {
    return this.usersServiceService.remove(id);
  }
}
