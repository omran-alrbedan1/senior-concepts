import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreateUserDto, UpdateUserDto, User } from '@app/common';
import { UserEntity } from './entities/user.entity';

function toUserResponse(entity: UserEntity): User {
  return {
    id: entity.id,
    username: entity.username,
    email: entity.email,
    createdAt:
      entity.createdAt instanceof Date
        ? entity.createdAt.toISOString()
        : new Date(entity.createdAt).toISOString(),
  };
}

@Injectable()
export class UsersServiceService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
  ) {}

  getHello(): string {
    return 'Hello from Users Service!';
  }

  async findAll(): Promise<User[]> {
    const users = await this.usersRepository.find({ order: { createdAt: 'ASC' } });
    return users.map(toUserResponse);
  }

  async findOne(id: string): Promise<User> {
    const user = await this.findEntityById(id);
    return toUserResponse(user);
  }

  async create(dto: CreateUserDto): Promise<User> {
    const existing = await this.findByUsernameOrEmail(dto.username, dto.email);
    if (existing) {
      throw new RpcException({
        statusCode: 409,
        message: 'Username or email already exists',
        error: 'Conflict',
      });
    }

    const entity = this.usersRepository.create({
      username: dto.username,
      email: dto.email,
    });

    try {
      const saved = await this.usersRepository.save(entity);
      return toUserResponse(saved);
    } catch (error) {
      this.rethrowDatabaseError(error);
    }
  }

  async update(id: string, dto: UpdateUserDto): Promise<User> {
    await this.findEntityById(id);

    const changes: { username?: string; email?: string } = {};
    if (dto.username !== undefined) {
      changes.username = dto.username;
    }
    if (dto.email !== undefined) {
      changes.email = dto.email;
    }

    if (Object.keys(changes).length > 0) {
      try {
        await this.usersRepository
          .createQueryBuilder()
          .update(UserEntity)
          .set(changes)
          .where('id = :id', { id })
          .execute();
      } catch (error) {
        this.rethrowDatabaseError(error);
      }
    }

    return this.findOne(id);
  }

  async remove(id: string): Promise<{ deleted: boolean; id: string }> {
    await this.findEntityById(id);
    await this.usersRepository.delete({ id });
    return { deleted: true, id };
  }

  private async findEntityById(id: string): Promise<UserEntity> {
    const user = await this.usersRepository
      .createQueryBuilder('user')
      .where('user.id = :id', { id })
      .getOne();

    if (!user) {
      throw new RpcException({
        statusCode: 404,
        message: `User ${id} not found`,
        error: 'Not Found',
      });
    }

    return user;
  }

  private findByUsernameOrEmail(username: string, email: string): Promise<UserEntity | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .where('user.username = :username OR user.email = :email', { username, email })
      .getOne();
  }

  private rethrowDatabaseError(error: unknown): never {
    if ((error as { code?: string })?.code === '23505') {
      throw new RpcException({
        statusCode: 409,
        message: 'Username or email already exists',
        error: 'Conflict',
      });
    }
    throw error;
  }
}
