import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";

export class RestoreBackupDto {
  @IsString()
  @MaxLength(128)
  @Matches(/^[a-zA-Z0-9_]+$/, {
    message: "targetDatabase must be a safe database identifier",
  })
  targetDatabase: string;

  @IsString()
  @MaxLength(256)
  confirm: string;

  @IsOptional()
  @IsBoolean()
  clean?: boolean;
}
