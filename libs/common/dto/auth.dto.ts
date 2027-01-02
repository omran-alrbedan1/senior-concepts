import { Type } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { UpdateUserDto, USERNAME_PATTERN } from './user.dto';

export class RegisterDto {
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

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(72)
  password: string;
}

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class UserIdDto {
  @IsUUID('4', { message: 'id must be a valid UUID' })
  id: string;
}

export class ValidateTokenDto {
  @IsUUID('4', { message: 'token must be a valid UUID' })
  token: string;
}

export class UpdateUserMessageDto {
  @IsUUID('4', { message: 'id must be a valid UUID' })
  id: string;

  @ValidateNested()
  @Type(() => UpdateUserDto)
  dto: UpdateUserDto;
}
