import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { randomUUID } from 'crypto';
import { AuthResponse, LoginDto, RegisterDto, User } from '@app/common';

interface Account {
  user: User;
  password: string;
}

@Injectable()
export class AuthServiceService {
  private readonly accounts = new Map<string, Account>();
  private readonly tokens = new Map<string, string>();

  getHello(): string {
    return 'Hello from Auth Service!';
  }

  register(dto: RegisterDto): AuthResponse {
    if (!dto?.username || !dto?.email || !dto?.password) {
      throw new RpcException({
        statusCode: 400,
        message: 'username, email and password are required',
      });
    }

    for (const account of this.accounts.values()) {
      if (account.user.username === dto.username || account.user.email === dto.email) {
        throw new RpcException({
          statusCode: 409,
          message: 'Username or email already registered',
        });
      }
    }

    const user: User = {
      id: randomUUID(),
      username: dto.username,
      email: dto.email,
      createdAt: new Date().toISOString(),
    };
    this.accounts.set(user.id, { user, password: dto.password });

    return this.issueToken(user);
  }

  login(dto: LoginDto): AuthResponse {
    const account = Array.from(this.accounts.values()).find(
      (item) => item.user.username === dto?.username,
    );

    if (!account || account.password !== dto?.password) {
      throw new RpcException({
        statusCode: 401,
        message: 'Invalid credentials',
      });
    }

    return this.issueToken(account.user);
  }

  validate(token: string): User {
    const userId = this.tokens.get(token);
    const account = userId ? this.accounts.get(userId) : undefined;

    if (!account) {
      throw new RpcException({
        statusCode: 401,
        message: 'Invalid or expired token',
      });
    }

    return account.user;
  }

  private issueToken(user: User): AuthResponse {
    const accessToken = randomUUID();
    this.tokens.set(accessToken, user.id);
    return { accessToken, user };
  }
}
