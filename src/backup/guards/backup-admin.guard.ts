import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Request } from "express";
import { Configuration } from "../../config/configuration";

@Injectable()
export class BackupAdminGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const backup = this.configService.get("backup", { infer: true });
    const expected = backup.adminToken;
    if (!expected) {
      throw new BadRequestException(
        "BACKUP_ADMIN_TOKEN is not configured; manual backup API is disabled",
      );
    }

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers["x-backup-token"];
    const provided = Array.isArray(header) ? header[0] : header;
    if (!provided || provided !== expected) {
      throw new UnauthorizedException("Invalid backup admin token");
    }
    return true;
  }
}
