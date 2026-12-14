import { SafeUser } from '../../users/users.service.js';
import { AuthTokens } from './auth-tokens.interface.js';
import { ApiResponse } from '../../common/interfaces/api-response.interface.js';

export interface AuthUserData {
  user: SafeUser;
}

export interface AuthTokensData {
  tokens: AuthTokens;
}

export interface LoginData {
  user: SafeUser;
  tokens: AuthTokens;
}

export type RegisterResponse = ApiResponse<AuthUserData>;
export type LoginResponse = ApiResponse<LoginData>;
export type RefreshResponse = ApiResponse<AuthTokensData>;
export type MeResponse = ApiResponse<AuthUserData>;
export type MessageResponse = ApiResponse<null>;
export type AdminPingResponse = ApiResponse<{ ok: true }>;
