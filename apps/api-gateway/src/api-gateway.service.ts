import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  AUTH_PATTERNS,
  AUTH_SERVICE,
  AuthResponse,
  CreateUserDto,
  LoginDto,
  RegisterDto,
  UpdateUserDto,
  User,
  USERS_PATTERNS,
  USERS_SERVICE,
} from '@app/common';
import { firstValueFrom, timeout } from 'rxjs';

@Injectable()
export class ApiGatewayService {
  constructor(
    @Inject(AUTH_SERVICE) private readonly authClient: ClientProxy,
    @Inject(USERS_SERVICE) private readonly usersClient: ClientProxy,
  ) {}

  getHello(): string {
    return 'Hello World!';
  }

  async getHealth(): Promise<Record<string, string>> {
    const [auth, users] = await Promise.all([
      this.forward<string>(this.authClient, AUTH_PATTERNS.HELLO),
      this.forward<string>(this.usersClient, USERS_PATTERNS.HELLO),
    ]);

    return { gateway: 'Hello World!', auth, users };
  }

  register(dto: RegisterDto): Promise<AuthResponse> {
    return this.forward<AuthResponse>(this.authClient, AUTH_PATTERNS.REGISTER, dto);
  }

  login(dto: LoginDto): Promise<AuthResponse> {
    return this.forward<AuthResponse>(this.authClient, AUTH_PATTERNS.LOGIN, dto);
  }

  validate(token: string): Promise<User> {
    return this.forward<User>(this.authClient, AUTH_PATTERNS.VALIDATE, { token });
  }

  logout(token: string): Promise<{ loggedOut: boolean }> {
    return this.forward<{ loggedOut: boolean }>(this.authClient, AUTH_PATTERNS.LOGOUT, {
      token,
    });
  }

  findAllUsers(): Promise<User[]> {
    return this.forward<User[]>(this.usersClient, USERS_PATTERNS.FIND_ALL);
  }

  findUser(id: string): Promise<User> {
    return this.forward<User>(this.usersClient, USERS_PATTERNS.FIND_ONE, { id });
  }

  createUser(dto: CreateUserDto): Promise<User> {
    return this.forward<User>(this.usersClient, USERS_PATTERNS.CREATE, dto);
  }

  updateUser(id: string, dto: UpdateUserDto): Promise<User> {
    return this.forward<User>(this.usersClient, USERS_PATTERNS.UPDATE, { id, dto });
  }

  removeUser(id: string): Promise<{ deleted: boolean; id: string }> {
    return this.forward<{ deleted: boolean; id: string }>(this.usersClient, USERS_PATTERNS.REMOVE, { id });
  }

  private async forward<T>(client: ClientProxy, pattern: string, payload?: unknown): Promise<T> {
    try {
      return await firstValueFrom(client.send<T>(pattern, payload ?? {}).pipe(timeout(5000)));
    } catch (error) {
      const rpcError = error as { statusCode?: number; message?: unknown; error?: string };
      if (rpcError && typeof rpcError === 'object' && rpcError.statusCode) {
        throw new HttpException(
          {
            statusCode: rpcError.statusCode,
            message: rpcError.message,
            ...(rpcError.error ? { error: rpcError.error } : {}),
          },
          rpcError.statusCode,
        );
      }
      throw new HttpException(
        typeof rpcError?.message === 'string' ? rpcError.message : 'Microservice unavailable',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
