import { Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { TenantConnectionService } from '../tenancy/tenant-connection.service.js';
import { UsersService } from '../users/users.service.js';
import { TenantSecret } from './entities/tenant-secret.entity.js';
import { CredentialsDto } from './dto/credentials.dto.js';
import { decrypt, encrypt } from '../utils/crypto.util.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly tenantConnectionService: TenantConnectionService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async login(credentials: CredentialsDto, tenantId: string) {
    const user = await this.usersService.getUserByEmail(tenantId, credentials.email);
    if (!user) {
      throw new UnauthorizedException('Wrong credentials');
    }

    const passwordMatch = await bcrypt.compare(credentials.password, user.passwordHash);
    if (!passwordMatch) {
      throw new UnauthorizedException('Wrong credentials');
    }

    const secretKey = await this.fetchAccessTokenSecretSigningKey(tenantId);
    const accessToken = await this.jwtService.sign(
      { userId: user.id },
      { secret: secretKey, expiresIn: '10h' },
    );

    return { accessToken, tenantId };
  }

  async createSecretKeyForNewTenant(tenantId: string): Promise<void> {
    const jwtSecret = randomBytes(96).toString('base64url');
    const encryptedSecret = encrypt(jwtSecret);

    const repository = await this.tenantConnectionService.getTenantRepository(
      TenantSecret,
      tenantId,
    );
    await repository.save(repository.create({ jwtSecret: encryptedSecret }));
  }

  async fetchAccessTokenSecretSigningKey(tenantId: string): Promise<string> {
    const repository = await this.tenantConnectionService.getTenantRepository(
      TenantSecret,
      tenantId,
    );
    const secret = await repository.findOne({ where: {} });
    if (!secret) {
      throw new InternalServerErrorException('Tenant secret not found');
    }
    return decrypt(secret.jwtSecret);
  }
}
