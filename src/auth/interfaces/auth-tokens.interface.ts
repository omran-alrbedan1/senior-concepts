export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
}

export interface AuthenticatedRequestUser {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
}
