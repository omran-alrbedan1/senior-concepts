import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  Body,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { Response } from "express";
import { BackupService } from "./backup.service";
import { BackupAdminGuard } from "./guards/backup-admin.guard";
import { RestoreBackupDto } from "./dto/restore-backup.dto";

@Controller("backups")
@UseGuards(BackupAdminGuard)
export class BackupController {
  constructor(private readonly backupService: BackupService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async createBackup() {
    const record = await this.backupService.triggerBackup("manual");
    return {
      message: "Backup accepted",
      backupId: record.id,
      status: record.status,
      filename: record.filename,
    };
  }

  @Get()
  async list(@Query("limit") limit?: string) {
    const parsed = limit ? Number(limit) : 50;
    const items = await this.backupService.listBackups(
      Number.isFinite(parsed) ? parsed : 50,
    );
    return { items };
  }

  @Get(":id")
  async get(@Param("id", new ParseUUIDPipe()) id: string) {
    return this.backupService.getBackup(id);
  }

  @Get(":id/download")
  async download(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Res() res: Response,
  ) {
    const { path, filename } = await this.backupService.getDownloadPath(id);
    res.download(path, filename);
  }

  @Post(":id/restore")
  @HttpCode(HttpStatus.OK)
  async restore(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: RestoreBackupDto,
  ) {
    return this.backupService.restoreBackup(id, dto);
  }
}
