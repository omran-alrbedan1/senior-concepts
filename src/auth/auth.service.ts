import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { JwtSignOptions } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { UsersService } from '../users/users.service.js';
import { User } from '../users/entities/user.entity.js';
import { PasswordService } from './password.service.js';
import { PasswordBreachService } from './password-breach.service.js';
import { TokenHashService } from './token-hash.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { PasswordResetService } from '../password-reset/password-reset.service.js';
import { EmailVerificationService } from '../email-verification/email-verification.service.js';
import { MailService } from '../mail/mail.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { VerifyEmailDto } from './dto/verify-email.dto.js';
import { ResendVerificationDto } from './dto/resend-verification.dto.js';
import { AuthTokens } from './interfaces/auth-tokens.interface.js';
import { JwtPayload, RefreshJwtPayload } from '../common/interfaces/authenticated-user.interface.js';
import { RefreshTokenValidationResult } from './strategies/jwt-refresh.strategy.js';
import { Role } from '../authorization/enums/role.enum.js';
import {
  LoginResponse,
  MeResponse,
  MessageResponse,
  RefreshResponse,
  RegisterResponse,
} from './interfaces/auth-response.interface.js';
import { buildResponse } from '../common/interfaces/api-response.interface.js';

const INVALID_CREDENTIALS = 'Invalid credentials';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessSecret: string;
  private readonly accessExpiresIn: string;
  private readonly refreshSecret: string;
  private readonly refreshExpiresIn: string;
  private readonly resetExpiresMinutes: number;
  private readonly emailVerificationExpiresMinutes: number;
  private readonly passwordMinLength: number;
  private readonly loginMaxFailedAttempts: number;
  private readonly loginLockoutMinutes: number;
  private readonly appUrl: string;

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordService: PasswordService,
    private readonly passwordBreachService: PasswordBreachService,
    private readonly tokenHashService: TokenHashService,
    private readonly sessionsService: SessionsService,
    private readonly passwordResetService: PasswordResetService,
    private readonly emailVerificationService: EmailVerificationService,
    private readonly mailService: MailService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    this.accessSecret = this.configService.getOrThrow<string>('auth.jwtAccessSecret');
    this.accessExpiresIn = this.configService.getOrThrow<string>('auth.jwtAccessExpiresIn');
    this.refreshSecret = this.configService.getOrThrow<string>('auth.jwtRefreshSecret');
    this.refreshExpiresIn = this.configService.getOrThrow<string>('auth.jwtRefreshExpiresIn');
    this.resetExpiresMinutes = this.configService.getOrThrow<number>('auth.passwordResetExpiresInMinutes');
    this.emailVerificationExpiresMinutes = this.configService.getOrThrow<number>('auth.emailVerificationExpiresInMinutes');
    this.passwordMinLength = this.configService.getOrThrow<number>('auth.passwordMinLength');
    this.loginMaxFailedAttempts = this.configService.getOrThrow<number>('auth.loginMaxFailedAttempts');
    this.loginLockoutMinutes = this.configService.getOrThrow<number>('auth.loginLockoutMinutes');
    this.appUrl = this.configService.getOrThrow<string>('app.url');
  }

  async register(dto: RegisterDto): Promise<RegisterResponse> {
    const email = this.usersService.normalizeEmail(dto.email);
    await this.assertPasswordAllowed(dto.password);
    const passwordHash = await this.passwordService.hash(dto.password);
    const user = await this.usersService.create({ email, passwordHash });
    await this.issueEmailVerification(user);
    return buildResponse('User registered successfully', { user: this.usersService.toSafeUser(user) });
  }

  async login(dto: LoginDto): Promise<LoginResponse> {
    const email = this.usersService.normalizeEmail(dto.email);
    const user = await this.usersService.findByEmailWithPassword(email);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!user.isActive) {
      throw new ForbiddenException('Account is inactive');
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new HttpException(
        'Account is temporarily locked due to too many failed attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const valid = await this.passwordService.compare(dto.password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= this.loginMaxFailedAttempts;
      await this.usersService.registerFailedLoginAttempt(
        user.id,
        shouldLock ? new Date(Date.now() + this.loginLockoutMinutes * 60 * 1000) : null,
      );
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await this.usersService.resetLoginAttempts(user.id);
    }

    const safeUser = this.usersService.toSafeUser(user);
    const tokens = await this.issueTokens(user.id, user.email, user.role);
    return buildResponse('Login successful', { user: safeUser, tokens });
  }

  async refresh(payload: RefreshTokenValidationResult): Promise<RefreshResponse> {
    const session = await this.sessionsService.findById(payload.sid);
    if (!session) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const presentedHash = this.tokenHashService.hashToken(payload.refreshToken);

    if (session.revokedAt || session.tokenHash !== presentedHash) {
      if (session.familyId === payload.familyId) {
        await this.sessionsService.revokeFamily(payload.familyId);
      }
      throw new UnauthorizedException('Refresh token reuse detected');
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    if (session.userId !== payload.sub) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.usersService.findActiveById(payload.sub);
    if (!user) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const familyId = payload.familyId;
    const newSessionId = randomUUID();
    const refreshJti = this.tokenHashService.generateId();
    const refreshToken = await this.signRefreshToken({
      sub: user.id,
      sid: newSessionId,
      familyId,
      jti: refreshJti,
    });
    const newTokenHash = this.tokenHashService.hashToken(refreshToken);
    const expiresAt = this.computeRefreshExpiry();

    await this.sessionsService.getDataSource().transaction(async (manager) => {
      const consumed = await this.sessionsService.consumeForRotation(payload.sid, presentedHash, manager);
      if (!consumed) {
        await this.sessionsService.revokeFamily(familyId, manager);
        throw new UnauthorizedException('Refresh token reuse detected');
      }

      await this.sessionsService.create(
        {
          sessionId: newSessionId,
          userId: user.id,
          tokenHash: newTokenHash,
          familyId,
          expiresAt,
        },
        manager,
      );

      await this.sessionsService.markReplaced(payload.sid, newSessionId, manager);
    });

    const accessToken = await this.signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
      jti: this.tokenHashService.generateId(),
    });

    return buildResponse('Tokens refreshed successfully', {
      tokens: {
        accessToken,
        refreshToken,
        tokenType: 'Bearer',
        expiresIn: this.accessExpiresIn,
      },
    });
  }

  async logout(refreshPayload: RefreshTokenValidationResult): Promise<MessageResponse> {
    const session = await this.sessionsService.findById(refreshPayload.sid);
    if (!session) {
      return buildResponse('Logged out', null);
    }

    const presentedHash = this.tokenHashService.hashToken(refreshPayload.refreshToken);
    if (session.userId !== refreshPayload.sub || session.tokenHash !== presentedHash) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (!session.revokedAt) {
      await this.sessionsService.revokeById(refreshPayload.sid);
    }
    return buildResponse('Logged out', null);
  }

  async logoutAll(userId: string): Promise<MessageResponse> {
    await this.sessionsService.revokeAllForUser(userId);
    return buildResponse('Logged out from all devices', null);
  }

  async me(userId: string): Promise<MeResponse> {
    const user = await this.usersService.getSafeById(userId);
    return buildResponse('Profile fetched successfully', { user });
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<MessageResponse> {
    const generic = buildResponse('If an account with that email exists, a password reset link has been sent.', null);
    const email = this.usersService.normalizeEmail(dto.email);
    const user = await this.usersService.findByEmail(email);
    if (!user || !user.isActive) {
      return generic;
    }

    const rawToken = this.tokenHashService.generateRandomToken();
    const tokenHash = this.tokenHashService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + this.resetExpiresMinutes * 60 * 1000);

    await this.passwordResetService.create(user.id, tokenHash, expiresAt);
    await this.mailService.sendPasswordReset({
      to: user.email,
      resetToken: rawToken,
      expiresInMinutes: this.resetExpiresMinutes,
    });

    return generic;
  }

  async resetPassword(dto: ResetPasswordDto): Promise<MessageResponse> {
    await this.assertPasswordAllowed(dto.newPassword);
    const tokenHash = this.tokenHashService.hashToken(dto.token);
    await this.passwordResetService.getDataSource().transaction(async (manager) => {
      const consumed = await this.passwordResetService.consumeValidToken(tokenHash, manager);
      if (!consumed) {
        throw new BadRequestException('Invalid or expired reset token');
      }

      const passwordHash = await this.passwordService.hash(dto.newPassword);
      await this.usersService.updatePasswordHash(consumed.userId, passwordHash, manager);
      await this.sessionsService.revokeAllForUser(consumed.userId, manager);
      await this.passwordResetService.invalidateActiveTokensForUser(consumed.userId, manager);
    });

    return buildResponse('Password has been reset successfully', null);
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<MessageResponse> {
    const user = await this.usersService.findByIdWithPassword(userId);
    if (!user || !user.passwordHash) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (!user.isActive) {
      throw new ForbiddenException('Account is inactive');
    }

    const valid = await this.passwordService.compare(dto.currentPassword, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('New password must be different from current password');
    }
    await this.assertPasswordAllowed(dto.newPassword);

    const newHash = await this.passwordService.hash(dto.newPassword);
    await this.sessionsService.getDataSource().transaction(async (manager) => {
      await this.usersService.updatePasswordHash(userId, newHash, manager);
      await this.sessionsService.revokeAllForUser(userId, manager);
    });

    return buildResponse('Password changed successfully', null);
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<MessageResponse> {
    const tokenHash = this.tokenHashService.hashToken(dto.token);
    await this.emailVerificationService.getDataSource().transaction(async (manager) => {
      const consumed = await this.emailVerificationService.consumeValidToken(tokenHash, manager);
      if (!consumed) {
        throw new BadRequestException('Invalid or expired verification token');
      }
      await this.usersService.markEmailVerified(consumed.userId, manager);
      await this.emailVerificationService.invalidateActiveTokensForUser(consumed.userId, manager);
    });
    return buildResponse('Email verified successfully', null);
  }

  async resendVerification(dto: ResendVerificationDto): Promise<MessageResponse> {
    const generic = buildResponse(
      'If an account with that email exists and is not verified, a verification link has been sent.',
      null,
    );
    const email = this.usersService.normalizeEmail(dto.email);
    const user = await this.usersService.findByEmail(email);
    if (!user || !user.isActive || user.emailVerified) {
      return generic;
    }

    await this.emailVerificationService.invalidateActiveTokensForUser(user.id);
    await this.issueEmailVerification(user);
    return generic;
  }

  private async issueEmailVerification(user: User): Promise<void> {
    const rawToken = this.tokenHashService.generateRandomToken();
    const tokenHash = this.tokenHashService.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + this.emailVerificationExpiresMinutes * 60 * 1000);

    await this.emailVerificationService.create(user.id, tokenHash, expiresAt);
    try {
      await this.mailService.sendEmailVerification({
        to: user.email,
        verifyUrl: `${this.appUrl}/verify-email?token=${encodeURIComponent(rawToken)}`,
        expiresInMinutes: this.emailVerificationExpiresMinutes,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send verification email for user ${user.id}: ${(error as Error).message}`,
      );
    }
  }

  private async assertPasswordAllowed(password: string): Promise<void> {
    if (password.length < this.passwordMinLength || password.length > 128) {
      throw new BadRequestException(
        `Password must be between ${this.passwordMinLength} and 128 characters`,
      );
    }
    if (await this.passwordBreachService.isBreached(password)) {
      throw new BadRequestException(
        'This password has appeared in a known data breach. Please choose a different password.',
      );
    }
  }

  async issueTokens(userId: string, email: string, role: Role): Promise<AuthTokens> {
    const familyId = randomUUID();
    const sessionId = randomUUID();
    const refreshJti = this.tokenHashService.generateId();

    const refreshToken = await this.signRefreshToken({
      sub: userId,
      sid: sessionId,
      familyId,
      jti: refreshJti,
    });

    const tokenHash = this.tokenHashService.hashToken(refreshToken);
    const expiresAt = this.computeRefreshExpiry();

    await this.sessionsService.create({
      sessionId,
      userId,
      tokenHash,
      familyId,
      expiresAt,
    });

    const accessToken = await this.signAccessToken({
      sub: userId,
      email,
      role,
      jti: this.tokenHashService.generateId(),
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: this.accessExpiresIn,
    };
  }

  private async signAccessToken(payload: JwtPayload): Promise<string> {
    return this.jwtService.signAsync(payload, {
      secret: this.accessSecret,
      expiresIn: this.accessExpiresIn as JwtSignOptions['expiresIn'],
    });
  }

  private async signRefreshToken(payload: RefreshJwtPayload): Promise<string> {
    return this.jwtService.signAsync(payload, {
      secret: this.refreshSecret,
      expiresIn: this.refreshExpiresIn as JwtSignOptions['expiresIn'],
    });
  }

  private computeRefreshExpiry(): Date {
    const ms = this.parseDurationToMs(this.refreshExpiresIn);
    return new Date(Date.now() + ms);
  }

  private parseDurationToMs(value: string): number {
    const match = /^(\d+)([smhd])$/.exec(value.trim());
    if (!match) {
      return 7 * 24 * 60 * 60 * 1000;
    }
    const amount = Number(match[1]);
    const unit = match[2];
    const multipliers: Record<string, number> = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
    };
    return amount * multipliers[unit];
  }
}
