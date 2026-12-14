import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException, HttpException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { Role } from '../authorization/enums/role.enum.js';

const VALID_PASSWORD = 'Str0ngP@ss!!';

function makeConfig() {
  const values: Record<string, string | number> = {
    'auth.jwtAccessSecret': 'access-secret-access-secret-access-secret',
    'auth.jwtAccessExpiresIn': '15m',
    'auth.jwtRefreshSecret': 'refresh-secret-refresh-secret-refresh-secret',
    'auth.jwtRefreshExpiresIn': '7d',
    'auth.passwordResetExpiresInMinutes': 15,
    'auth.emailVerificationExpiresInMinutes': 60,
    'auth.passwordMinLength': 12,
    'auth.loginMaxFailedAttempts': 3,
    'auth.loginLockoutMinutes': 15,
    'app.url': 'http://localhost:3000',
  };
  return { getOrThrow: (k: string) => values[k] };
}

describe('AuthService (unit)', () => {
  let service: AuthService;
  let users: any;
  let passwords: any;
  let breach: any;
  let tokens: any;
  let sessions: any;
  let resets: any;
  let emailVerification: any;
  let mail: any;
  let jwt: any;

  beforeEach(() => {
    users = {
      normalizeEmail: (e: string) => e.trim().toLowerCase(),
      create: vi.fn(),
      toSafeUser: (u: any) => ({ id: u.id, email: u.email, role: u.role, isActive: u.isActive }),
      findByEmailWithPassword: vi.fn(),
      findActiveById: vi.fn(),
      findByIdWithPassword: vi.fn(),
      getSafeById: vi.fn(),
      findByEmail: vi.fn(),
      updatePasswordHash: vi.fn(),
      registerFailedLoginAttempt: vi.fn(),
      resetLoginAttempts: vi.fn(),
      markEmailVerified: vi.fn(),
    };
    passwords = { hash: vi.fn(async (v: string) => `hashed:${v}`), compare: vi.fn() };
    breach = { isBreached: vi.fn(async () => false) };
    tokens = { hashToken: vi.fn((t: string) => `hash:${t}`), generateId: vi.fn(() => 'jti-1'), generateRandomToken: vi.fn(() => 'raw-token') };
    sessions = {
      create: vi.fn(),
      findById: vi.fn(),
      revokeById: vi.fn(),
      revokeFamily: vi.fn(),
      revokeAllForUser: vi.fn(),
      consumeForRotation: vi.fn(),
      markReplaced: vi.fn(),
      getDataSource: vi.fn(() => ({ transaction: async (cb: any) => cb({}) })),
    };
    resets = {
      create: vi.fn(),
      getDataSource: vi.fn(() => ({ transaction: async (cb: any) => cb({}) })),
      consumeValidToken: vi.fn(),
      invalidateActiveTokensForUser: vi.fn(),
    };
    emailVerification = {
      create: vi.fn(),
      getDataSource: vi.fn(() => ({ transaction: async (cb: any) => cb({}) })),
      consumeValidToken: vi.fn(),
      invalidateActiveTokensForUser: vi.fn(),
    };
    mail = {
      sendPasswordReset: vi.fn(),
      sendEmailVerification: vi.fn().mockResolvedValue(undefined),
    };
    jwt = { signAsync: vi.fn(async (_p: any, opts: any) => `signed:${opts.secret.includes('access') ? 'access' : 'refresh'}`) };

    service = new AuthService(
      users,
      passwords,
      breach,
      tokens,
      sessions,
      resets,
      emailVerification,
      mail,
      jwt,
      makeConfig() as any,
    );
  });

  it('registers a user with normalized email and hashed password', async () => {
    users.create.mockResolvedValue({ id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true });
    const res = await service.register({ email: '  A@B.COM  ', password: VALID_PASSWORD } as any);
    expect(passwords.hash).toHaveBeenCalledWith(VALID_PASSWORD);
    expect(users.create).toHaveBeenCalledWith({ email: 'a@b.com', passwordHash: `hashed:${VALID_PASSWORD}` });
    expect(res.message).toBe('User registered successfully');
    expect(res.data.user).toMatchObject({ id: 'u1', email: 'a@b.com' });
    expect((res.data.user as any).passwordHash).toBeUndefined();
    expect(typeof res.date).toBe('string');
    expect(emailVerification.create).toHaveBeenCalled();
    expect(mail.sendEmailVerification).toHaveBeenCalled();
  });

  it('rejects registration with a short password', async () => {
    await expect(service.register({ email: 'a@b.com', password: 'short' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(users.create).not.toHaveBeenCalled();
  });

  it('rejects registration with a breached password', async () => {
    breach.isBreached.mockResolvedValue(true);
    await expect(service.register({ email: 'a@b.com', password: VALID_PASSWORD } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(users.create).not.toHaveBeenCalled();
  });

  it('rejects invalid login', async () => {
    users.findByEmailWithPassword.mockResolvedValue(null);
    await expect(service.login({ email: 'a@b.com', password: 'x' } as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('issues tokens on login for valid active user', async () => {
    users.findByEmailWithPassword.mockResolvedValue({
      id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true,
      passwordHash: 'hashed', failedLoginAttempts: 0, lockedUntil: null,
    });
    passwords.compare.mockResolvedValue(true);
    const res = await service.login({ email: 'a@b.com', password: VALID_PASSWORD } as any);
    expect(res.message).toBe('Login successful');
    expect(res.data.tokens.accessToken).toContain('signed:access');
    expect(res.data.tokens.refreshToken).toContain('signed:refresh');
    expect(sessions.create).toHaveBeenCalled();
  });

  it('records failed attempt and locks account at max attempts', async () => {
    users.findByEmailWithPassword.mockResolvedValue({
      id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true,
      passwordHash: 'hashed', failedLoginAttempts: 2, lockedUntil: null,
    });
    passwords.compare.mockResolvedValue(false);
    await expect(service.login({ email: 'a@b.com', password: 'wrong' } as any)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users.registerFailedLoginAttempt).toHaveBeenCalledWith('u1', expect.any(Date));
  });

  it('does not set lock before max attempts', async () => {
    users.findByEmailWithPassword.mockResolvedValue({
      id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true,
      passwordHash: 'hashed', failedLoginAttempts: 0, lockedUntil: null,
    });
    passwords.compare.mockResolvedValue(false);
    await expect(service.login({ email: 'a@b.com', password: 'wrong' } as any)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users.registerFailedLoginAttempt).toHaveBeenCalledWith('u1', null);
  });

  it('rejects login while account is locked', async () => {
    users.findByEmailWithPassword.mockResolvedValue({
      id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true,
      passwordHash: 'hashed', failedLoginAttempts: 5,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    passwords.compare.mockResolvedValue(true);
    await expect(service.login({ email: 'a@b.com', password: VALID_PASSWORD } as any)).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(sessions.create).not.toHaveBeenCalled();
  });

  it('resets failed attempts on successful login', async () => {
    users.findByEmailWithPassword.mockResolvedValue({
      id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true,
      passwordHash: 'hashed', failedLoginAttempts: 2, lockedUntil: null,
    });
    passwords.compare.mockResolvedValue(true);
    await service.login({ email: 'a@b.com', password: VALID_PASSWORD } as any);
    expect(users.resetLoginAttempts).toHaveBeenCalledWith('u1');
  });

  it('revokes family on refresh reuse (revoked session)', async () => {
    sessions.findById.mockResolvedValue({ id: 's1', userId: 'u1', tokenHash: 'hash:old', familyId: 'f1', revokedAt: new Date(), expiresAt: new Date(Date.now() + 10000) });
    await expect(
      service.refresh({ sub: 'u1', sid: 's1', familyId: 'f1', jti: 'j', refreshToken: 'old' } as any),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sessions.revokeFamily).toHaveBeenCalledWith('f1');
  });

  it('rotates refresh token on valid refresh', async () => {
    sessions.findById.mockResolvedValue({ id: 's1', userId: 'u1', tokenHash: 'hash:old', familyId: 'f1', revokedAt: null, expiresAt: new Date(Date.now() + 10000) });
    users.findActiveById.mockResolvedValue({ id: 'u1', email: 'a@b.com', role: Role.USER, isActive: true });
    sessions.consumeForRotation.mockResolvedValue(true);
    const res = await service.refresh({ sub: 'u1', sid: 's1', familyId: 'f1', jti: 'j', refreshToken: 'old' } as any);
    expect(res.message).toBe('Tokens refreshed successfully');
    expect(res.data.tokens.accessToken).toBeTruthy();
    expect(sessions.consumeForRotation).toHaveBeenCalled();
    expect(sessions.create).toHaveBeenCalled();
    expect(sessions.markReplaced).toHaveBeenCalled();
  });
});
