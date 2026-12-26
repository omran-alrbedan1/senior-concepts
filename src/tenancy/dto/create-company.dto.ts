import { Type } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateNested } from 'class-validator';
import { UserDto } from '../../users/dto/user.dto.js';

export class CreateCompanyDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  companyName: string;

  @ValidateNested()
  @Type(() => UserDto)
  user: UserDto;
}
