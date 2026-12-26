import { Body, Controller, Post } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { CredentialsDto } from './dto/credentials.dto.js';
import { TenantId } from '../tenancy/decorators/tenant-id.decorator.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(@Body() credentials: CredentialsDto, @TenantId() tenantId: string) {
    return this.authService.login(credentials, tenantId);
  }
}
