import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]+$/;

export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  @Matches(USERNAME_PATTERN, {
    message: 'username must contain only letters, numbers and underscores',
  })
  username: string;

  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(50)
  @Matches(USERNAME_PATTERN, {
    message: 'username must contain only letters, numbers and underscores',
  })
  username?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(255)
  email?: string;
}
