import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { randomUUID } from 'crypto';
import { CreateUserDto, UpdateUserDto, User } from '@app/common';

@Injectable()
export class UsersServiceService {
  private readonly users = new Map<string, User>();

  getHello(): string {
    return 'Hello from Users Service!';
  }

  findAll(): User[] {
    return Array.from(this.users.values());
  }

  findOne(id: string): User {
    const user = this.users.get(id);
    if (!user) {
      throw new RpcException({ statusCode: 404, message: `User ${id} not found` });
    }
    return user;
  }

  create(dto: CreateUserDto): User {
    if (!dto?.username || !dto?.email) {
      throw new RpcException({
        statusCode: 400,
        message: 'username and email are required',
      });
    }

    const user: User = {
      id: randomUUID(),
      username: dto.username,
      email: dto.email,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  update(id: string, dto: UpdateUserDto): User {
    const user = this.findOne(id);
    const updated: User = {
      ...user,
      ...(dto?.username !== undefined ? { username: dto.username } : {}),
      ...(dto?.email !== undefined ? { email: dto.email } : {}),
    };
    this.users.set(id, updated);
    return updated;
  }

  remove(id: string): { deleted: boolean; id: string } {
    this.findOne(id);
    this.users.delete(id);
    return { deleted: true, id };
  }
}
