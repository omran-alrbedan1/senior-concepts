import { Module } from "@nestjs/common";
import { ScheduleModule } from "@nestjs/schedule";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BackupController } from "./backup.controller";
import { BackupService } from "./backup.service";
import { BackupScheduler } from "./backup.scheduler";
import { BackupHistory } from "./entities/backup-history.entity";
import { LocalBackupStorageService } from "./storage/local-backup-storage.service";
import { PgDumpStrategy } from "./strategies/pg-dump.strategy";
import { PgRestoreStrategy } from "./strategies/pg-restore.strategy";
import { BackupAdminGuard } from "./guards/backup-admin.guard";
import { LoggingModule } from "../logging/logging.module";

@Module({
  imports: [
    LoggingModule,
    ScheduleModule.forRoot(),
    TypeOrmModule.forFeature([BackupHistory]),
  ],
  controllers: [BackupController],
  providers: [
    BackupService,
    BackupScheduler,
    LocalBackupStorageService,
    PgDumpStrategy,
    PgRestoreStrategy,
    BackupAdminGuard,
  ],
  exports: [BackupService],
})
export class BackupModule {}
