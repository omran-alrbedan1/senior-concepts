import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { seconds, Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { RefreshTokenDto } from './dto/refresh-token.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard.js';
import { Roles } from '../authorization/decorators/roles.decorator.js';
import { Permissions } from '../authorization/decorators/permissions.decorator.js';
import { Role } from '../authorization/enums/role.enum.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import type { RefreshTokenValidationResult } from './strategies/jwt-refresh.strategy.js';
import type {
  AdminPingResponse,
  LoginResponse,
  MeResponse,
  MessageResponse,
  RefreshResponse,
  RegisterResponse,
} from './interfaces/auth-response.interface.js';
import { buildResponse } from '../common/interfaces/api-response.interface.js';

const STRICT_AUTH_THROTTLE = { medium: { ttl: seconds(60), limit: 10 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @Post('register')
  async register(@Body() dto: RegisterDto): Promise<RegisterResponse> {
    return this.authService.register(dto);
  }

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() dto: LoginDto): Promise<LoginResponse> {
    return this.authService.login(dto);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtRefreshGuard)
  @Post('refresh')
  async refresh(
    @Body() _dto: RefreshTokenDto,
    @CurrentUser() user: RefreshTokenValidationResult,
  ): Promise<RefreshResponse> {
    return this.authService.refresh(user);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtRefreshGuard)
  @Post('logout')
  async logout(
    @Body() _dto: RefreshTokenDto,
    @CurrentUser() user: RefreshTokenValidationResult,
  ): Promise<MessageResponse> {
    return this.authService.logout(user);
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout-all')
  async logoutAll(@CurrentUser() user: AuthenticatedUser): Promise<MessageResponse> {
    return this.authService.logoutAll(user.id);
  }

  @Get('me')
  async me(@CurrentUser() user: AuthenticatedUser): Promise<MeResponse> {
    return this.authService.me(user.id);
  }

  @Get('permissions')
  permissions(@CurrentUser() user: AuthenticatedUser): { permissions: AuthenticatedUser['permissions'] } {
    return { permissions: user.permissions };
  }

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<MessageResponse> {
    return this.authService.forgotPassword(dto);
  }

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<MessageResponse> {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('verify-email')
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<MessageResponse> {
    return this.authService.verifyEmail(dto);
  }

  @Public()
  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('resend-verification')
  async resendVerification(@Body() dto: ResendVerificationDto): Promise<MessageResponse> {
    return this.authService.resendVerification(dto);
  }

  @Throttle(STRICT_AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post('change-password')
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<MessageResponse> {
    return this.authService.changePassword(user.id, dto);
  }

  @Roles(Role.ADMIN)
  @Permissions({ resource: 'admin', actions: ['read'] })
  @Get('admin/ping')
  adminPing(): AdminPingResponse {
    return buildResponse('Admin access granted', { ok: true });
  }
}
