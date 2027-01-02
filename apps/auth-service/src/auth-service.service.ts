import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { AuthResponse, LoginDto, RegisterDto, User } from '@app/common';
import { AccountEntity } from './entities/account.entity';
import { hashPassword, verifyPassword } from './utils/password.util';

function toUserResponse(entity: AccountEntity): User {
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
export class AuthServiceService {
  private readonly tokens = new Map<string, string>();

  constructor(
    @InjectRepository(AccountEntity)
    private readonly accountsRepository: Repository<AccountEntity>,
  ) {}

  getHello(): string {
    return 'Hello from Auth Service!';
  }

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existing = await this.accountsRepository
      .createQueryBuilder('account')
      .where('account.username = :username OR account.email = :email', {
        username: dto.username,
        email: dto.email,
      })
      .getOne();

    if (existing) {
      throw new RpcException({
        statusCode: 409,
        message: 'Username or email already registered',
        error: 'Conflict',
      });
    }

    const entity = this.accountsRepository.create({
      username: dto.username,
      email: dto.email,
      passwordHash: await hashPassword(dto.password),
    });

    try {
      const saved = await this.accountsRepository.save(entity);
      return this.issueToken(toUserResponse(saved));
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') {
        throw new RpcException({
          statusCode: 409,
          message: 'Username or email already registered',
          error: 'Conflict',
        });
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const account = await this.accountsRepository
      .createQueryBuilder('account')
      .addSelect('account.passwordHash')
      .where('account.username = :username', { username: dto.username })
      .getOne();

    if (!account || !(await verifyPassword(dto.password, account.passwordHash))) {
      throw new RpcException({
        statusCode: 401,
        message: 'Invalid credentials',
        error: 'Unauthorized',
      });
    }

    return this.issueToken(toUserResponse(account));
  }

  async validate(token: string): Promise<User> {
    const userId = this.tokens.get(token);

    if (!userId) {
      throw new RpcException({
        statusCode: 401,
        message: 'Invalid or expired token',
        error: 'Unauthorized',
      });
    }

    const account = await this.accountsRepository.findOne({ where: { id: userId } });
    if (!account) {
      this.tokens.delete(token);
      throw new RpcException({
        statusCode: 401,
        message: 'Invalid or expired token',
        error: 'Unauthorized',
      });
    }

    return toUserResponse(account);
  }

  logout(token: string): { loggedOut: boolean } {
    this.tokens.delete(token);
    return { loggedOut: true };
  }

  private issueToken(user: User): AuthResponse {
    const accessToken = randomUUID();
    this.tokens.set(accessToken, user.id);
    return { accessToken, user };
  }
}
