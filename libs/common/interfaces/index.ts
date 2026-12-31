export interface User {
  id: string;
  username: string;
  email: string;
  createdAt: string;
}

export interface CreateUserDto {
  username: string;
  email: string;
}

export interface UpdateUserDto {
  username?: string;
  email?: string;
}

export interface RegisterDto {
  username: string;
  email: string;
  password: string;
}

export interface LoginDto {
  username: string;
  password: string;
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}
