import {
  BadRequestException,
  Inject,
  Injectable,
  LoggerService,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { WINSTON_MODULE_NEST_PROVIDER } from "nest-winston";
import { Configuration } from "../config/configuration";
import { BackupHistory } from "./entities/backup-history.entity";
import { BackupStatus } from "./enums/backup-status.enum";

import { LocalBackupStorageService } from "./storage/local-backup-storage.service";
import { PgDumpStrategy } from "./strategies/pg-dump.strategy";
import { PgRestoreStrategy } from "./strategies/pg-restore.strategy";
import { RestoreBackupDto } from "./dto/restore-backup.dto";

const BACKUP_LOCK_KEY_1 = 0x626b7570; // 'bkup'
const BACKUP_LOCK_KEY_2 = 0x00000001;

@Injectable()
export class BackupService {
  private inFlight = false;

  constructor(
    @InjectRepository(BackupHistory)
    private readonly historyRepo: Repository<BackupHistory>,
    private readonly storage: LocalBackupStorageService,
    private readonly dumpStrategy: PgDumpStrategy,
    private readonly restoreStrategy: PgRestoreStrategy,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly dataSource: DataSource,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  /**
   * Creates a backup record and runs pg_dump asynchronously.
   * Returns immediately with the record id for manual API use.
   */
  async triggerBackup(
    trigger: "manual" | "scheduled" = "manual",
  ): Promise<BackupHistory> {
    const db = this.configService.get("database", { infer: true });
    if (this.inFlight) {
      this.logger.warn({
        message: "Backup skipped: in-process lock held",
        trigger,
        event: "backup.lock_rejected",
      });
      throw new BadRequestException(
        "A backup is already running in this process",
      );
    }

    this.inFlight = true; // reserve slot before awaiting to avoid race
    try {
      await this.storage.ensureBaseDirectory();
      const startedAt = new Date();
      const filename = this.storage.generateFilename(startedAt);
      const history = await this.historyRepo.save(
        this.historyRepo.create({
          filename,
          databaseName: db.database,
          status: BackupStatus.PENDING,
          startedAt,
          completedAt: null,
          duration: null,
          fileSize: null,
          errorMessage: null,
        }),
      );

      void this.executeBackup(
        history.id,
        filename,
        startedAt,
        trigger,
        true,
      ).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error({
          message: "Unhandled backup execution error",
          event: "backup.unhandled_error",
          backupId: history.id,
          error: message,
        });
      });

      return history;
    } catch (error) {
      this.inFlight = false;
      throw error;
    }
  }

  /**
   * Runs backup synchronously (used by scheduler/tests when caller wants completion).
   */
  async createBackup(
    trigger: "manual" | "scheduled" = "manual",
  ): Promise<BackupHistory> {
    const db = this.configService.get("database", { infer: true });
    if (this.inFlight) {
      this.logger.warn({
        message: "Backup skipped: in-process lock held",
        trigger,
        event: "backup.lock_rejected",
      });
      throw new BadRequestException(
        "A backup is already running in this process",
      );
    }
    this.inFlight = true;
    await this.storage.ensureBaseDirectory();
    const startedAt = new Date();
    const filename = this.storage.generateFilename(startedAt);
    const history = await this.historyRepo.save(
      this.historyRepo.create({
        filename,
        databaseName: db.database,
        status: BackupStatus.PENDING,
        startedAt,
        completedAt: null,
        duration: null,
        fileSize: null,
        errorMessage: null,
      }),
    );

    await this.executeBackup(history.id, filename, startedAt, trigger, true);
    return this.historyRepo.findOneByOrFail({ id: history.id });
  }

  private async executeBackup(
    historyId: string,
    filename: string,
    startedAt: Date,
    trigger: "manual" | "scheduled",
    slotReserved = false,
  ): Promise<void> {
    const db = this.configService.get("database", { infer: true });
    if (!slotReserved) this.inFlight = true;
    const lock = await this.tryAcquireDbLock();
    if (!lock.acquired) {
      this.inFlight = false;
      await this.historyRepo.update(historyId, {
        status: BackupStatus.FAILED,
        completedAt: new Date(),
        errorMessage:
          "Skipped: could not acquire database advisory lock (another instance may be running a backup)",
      });
      this.logger.warn({
        message: "Backup skipped: DB advisory lock not acquired",
        trigger,
        event: "backup.lock_rejected",
        backupId: historyId,
      });
      throw new BadRequestException(
        "Another backup is already running (database lock)",
      );
    }

    this.logger.log({
      message: "Backup started",
      event: "backup.started",
      backupId: historyId,
      filename,
      trigger,
      database: db.database,
    });
    await this.historyRepo.update(historyId, { status: BackupStatus.RUNNING });

    const filePath = this.storage.resolveSafePath(filename);
    try {
      const result = await this.dumpStrategy.run({ outputPath: filePath });
      await this.historyRepo.update(historyId, {
        status: BackupStatus.SUCCESS,
        completedAt: result.completedAt,
        duration: result.durationMs,
        fileSize: String(result.fileSize),
      });
      this.logger.log({
        message: "Backup completed",
        event: "backup.completed",
        backupId: historyId,
        filename,
        durationMs: result.durationMs,
        fileSize: result.fileSize,
      });

      await this.cleanupOldBackupsSafe();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.safeDeleteIncomplete(filename);
      await this.historyRepo.update(historyId, {
        status: BackupStatus.FAILED,
        completedAt: new Date(),
        duration: Date.now() - startedAt.getTime(),
        errorMessage: message.slice(0, 2000),
      });
      this.logger.error({
        message: "Backup failed",
        event: "backup.failed",
        backupId: historyId,
        filename,
        error: message,
      });
      throw error;
    } finally {
      await this.releaseDbLock(lock.connection).catch((e) => {
        this.logger.error({
          message: "Failed to release DB backup lock",
          event: "backup.lock_release_failed",
          error: e instanceof Error ? e.message : String(e),
        });
      });
      this.inFlight = false;
    }
  }

  async listBackups(limit = 50): Promise<BackupHistory[]> {
    return this.historyRepo.find({
      order: { createdAt: "DESC" },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  async getBackup(id: string): Promise<BackupHistory> {
    const row = await this.historyRepo.findOne({ where: { id } });
    if (!row) throw new NotFoundException("Backup not found");
    return row;
  }

  async getDownloadPath(
    id: string,
  ): Promise<{ path: string; filename: string }> {
    const row = await this.getBackup(id);
    if (row.status !== BackupStatus.SUCCESS) {
      throw new BadRequestException("Backup is not available for download");
    }
    const exists = await this.storage.exists(row.filename);
    if (!exists) throw new NotFoundException("Backup file is missing on disk");
    const stat = await this.storage.stat(row.filename);
    if (stat.size <= 0) throw new BadRequestException("Backup file is empty");
    return {
      path: this.storage.resolveSafePath(row.filename),
      filename: row.filename,
    };
  }

  async restoreBackup(
    id: string,
    dto: RestoreBackupDto,
  ): Promise<{ message: string; targetDatabase: string; durationMs: number }> {
    const backupCfg = this.configService.get("backup", { infer: true });
    const db = this.configService.get("database", { infer: true });

    if (!backupCfg.restoreConfirmToken) {
      throw new BadRequestException(
        "BACKUP_RESTORE_CONFIRM_TOKEN is not configured; restore is disabled",
      );
    }
    if (dto.confirm !== backupCfg.restoreConfirmToken) {
      throw new BadRequestException("Invalid restore confirmation token");
    }
    if (dto.targetDatabase === db.database) {
      throw new BadRequestException(
        "Refusing to restore into the configured primary database; use a separate target database",
      );
    }

    const row = await this.getBackup(id);
    if (row.status !== BackupStatus.SUCCESS) {
      throw new BadRequestException("Only successful backups can be restored");
    }
    const exists = await this.storage.exists(row.filename);
    if (!exists) throw new NotFoundException("Backup file is missing on disk");

    const result = await this.dataSource.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dto.targetDatabase],
    );
    if (!Array.isArray(result) || result.length === 0) {
      throw new BadRequestException(
        `Target database does not exist: ${dto.targetDatabase}`,
      );
    }

    this.logger.log({
      message: "Restore started",
      event: "backup.restore_started",
      backupId: id,
      filename: row.filename,
      targetDatabase: dto.targetDatabase,
    });
    try {
      const r = await this.restoreStrategy.run({
        backupFilePath: this.storage.resolveSafePath(row.filename),
        backupFilename: row.filename,
        targetDatabase: dto.targetDatabase,
        clean: dto.clean ?? false,
      });
      this.logger.log({
        message: "Restore completed",
        event: "backup.restore_completed",
        backupId: id,
        targetDatabase: dto.targetDatabase,
        durationMs: r.durationMs,
      });
      return {
        message: "Restore completed",
        targetDatabase: dto.targetDatabase,
        durationMs: r.durationMs,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error({
        message: "Restore failed",
        event: "backup.restore_failed",
        backupId: id,
        targetDatabase: dto.targetDatabase,
        error: message,
      });
      throw error;
    }
  }

  async cleanupOldBackupsSafe(): Promise<void> {
    try {
      await this.cleanupOldBackups();
    } catch (error) {
      this.logger.error({
        message: "Backup cleanup failed",
        event: "backup.cleanup_failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async cleanupOldBackups(): Promise<{ deleted: string[] }> {
    const cfg = this.configService.get("backup", { infer: true });
    const cutoff = Date.now() - cfg.retentionDays * 24 * 60 * 60 * 1000;
    const files = await this.storage.listBackupFiles();
    const successful = await this.historyRepo.find({
      where: { status: BackupStatus.SUCCESS },
      order: { createdAt: "DESC" },
    });
    const latestSuccess = successful[0]?.filename;
    const deleted: string[] = [];

    this.logger.log({
      message: "Backup cleanup started",
      event: "backup.cleanup_started",
      retentionDays: cfg.retentionDays,
      candidates: files.length,
    });

    for (const filename of files) {
      if (filename === latestSuccess) continue;
      const active = await this.historyRepo.count({
        where: { filename, status: BackupStatus.RUNNING },
      });
      const pending = await this.historyRepo.count({
        where: { filename, status: BackupStatus.PENDING },
      });
      if (active > 0 || pending > 0) continue;

      const stat = await this.storage.stat(filename);
      if (stat.mtime.getTime() >= cutoff) continue;

      await this.storage.delete(filename);
      deleted.push(filename);
      this.logger.log({
        message: "Old backup deleted",
        event: "backup.deleted",
        filename,
        mtime: stat.mtime.toISOString(),
      });
    }

    return { deleted };
  }

  private async tryAcquireDbLock(): Promise<{
    acquired: boolean;
    connection: import("typeorm").QueryRunner | null;
  }> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    try {
      const rows = (await qr.query(
        "SELECT pg_try_advisory_lock($1, $2) AS locked",
        [BACKUP_LOCK_KEY_1, BACKUP_LOCK_KEY_2],
      )) as Array<{ locked: boolean }>;
      const acquired = Boolean(rows?.[0]?.locked);
      if (!acquired) {
        await qr.release();
        return { acquired: false, connection: null };
      }
      this.logger.log({
        message: "DB advisory lock acquired",
        event: "backup.lock_acquired",
      });
      return { acquired: true, connection: qr };
    } catch (error) {
      await qr.release().catch(() => undefined);
      throw error;
    }
  }

  private async releaseDbLock(
    qr: import("typeorm").QueryRunner | null,
  ): Promise<void> {
    if (!qr) return;
    try {
      await qr.query("SELECT pg_advisory_unlock($1, $2)", [
        BACKUP_LOCK_KEY_1,
        BACKUP_LOCK_KEY_2,
      ]);
      this.logger.log({
        message: "DB advisory lock released",
        event: "backup.lock_released",
      });
    } finally {
      await qr.release();
    }
  }

  private async safeDeleteIncomplete(filename: string): Promise<void> {
    try {
      if (await this.storage.exists(filename)) {
        await this.storage.delete(filename);
        this.logger.warn({
          message: "Incomplete backup file deleted",
          event: "backup.incomplete_deleted",
          filename,
        });
      }
    } catch (error) {
      this.logger.error({
        message: "Failed to delete incomplete backup file",
        event: "backup.incomplete_delete_failed",
        filename,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
