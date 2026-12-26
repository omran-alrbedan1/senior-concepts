import {
  BadRequestException,
  LoggerService,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Configuration } from "../config/configuration";
import { DataSource, Repository } from "typeorm";
import { BackupService } from "./backup.service";
import { BackupHistory } from "./entities/backup-history.entity";
import { BackupStatus } from "./enums/backup-status.enum";
import { LocalBackupStorageService } from "./storage/local-backup-storage.service";
import { PgDumpStrategy } from "./strategies/pg-dump.strategy";
import { PgRestoreStrategy } from "./strategies/pg-restore.strategy";

const logger = {
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  verbose: jest.fn(),
} as unknown as LoggerService;

interface MockContext {
  service: BackupService;
  historyRepo: Record<string, jest.Mock>;
  storage: Record<string, jest.Mock>;
  dumpStrategy: Record<string, jest.Mock>;
  restoreStrategy: Record<string, jest.Mock>;
  dataSource: Record<string, jest.Mock>;
  queryRunner: Record<string, jest.Mock>;
}

function makeContext(
  overrides: Partial<{
    retentionDays: number;
    adminToken: string;
    restoreConfirmToken: string;
    pgLockResult: boolean;
  }> = {},
): MockContext {
  const cfg = overrides;
  const configService = {
    get: (key: string) => {
      if (key === "database")
        return {
          database: "production_db",
          host: "localhost",
          port: 5436,
          username: "postgres",
          password: "secret",
        };
      if (key === "backup") {
        return {
          retentionDays: cfg.retentionDays ?? 14,
          adminToken: cfg.adminToken ?? "admin",
          restoreConfirmToken: cfg.restoreConfirmToken ?? "CONFIRM",
        };
      }
      return undefined;
    },
  } as unknown as ConfigService<Configuration, true>;

  const queryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    query: jest.fn().mockImplementation((sql: string) => {
      if (sql.includes("pg_try_advisory_lock"))
        return Promise.resolve([{ locked: cfg.pgLockResult ?? true }]);
      return Promise.resolve([]);
    }),
    release: jest.fn().mockResolvedValue(undefined),
  };

  const historyRepo = {
    create: jest.fn((data) => ({ id: "history-1", ...data })),
    save: jest.fn(async (data) => data),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    findOneByOrFail: jest.fn().mockImplementation(async () => ({
      id: "history-1",
      status: BackupStatus.SUCCESS,
      filename: "backup-20261224-020000-123.dump",
    })),
    count: jest.fn().mockResolvedValue(0),
  };

  const storage = {
    ensureBaseDirectory: jest.fn().mockResolvedValue(undefined),
    generateFilename: jest
      .fn()
      .mockReturnValue("backup-20261224-020000-123.dump"),
    resolveSafePath: jest.fn((f: string) => `/backups/${f}`),
    exists: jest.fn().mockResolvedValue(true),
    stat: jest
      .fn()
      .mockResolvedValue({ size: 4096, mtime: new Date("2020-01-01") }),
    listBackupFiles: jest.fn().mockResolvedValue([]),
    delete: jest.fn().mockResolvedValue(undefined),
  };

  const dumpStrategy = {
    run: jest.fn().mockResolvedValue({
      filename: "backup-20261224-020000-123.dump",
      filePath: "/backups/backup-20261224-020000-123.dump",
      fileSize: 4096,
      startedAt: new Date(),
      completedAt: new Date(),
      durationMs: 42,
    }),
  };

  const restoreStrategy = {
    run: jest.fn().mockResolvedValue({
      backupFilename: "backup-20261224-020000-123.dump",
      targetDatabase: "restore_db",
      startedAt: new Date(),
      completedAt: new Date(),
      durationMs: 100,
    }),
  };

  const dataSource = {
    createQueryRunner: jest.fn().mockReturnValue(queryRunner),
    query: jest.fn().mockResolvedValue([{ "?column?": 1 }]),
  };

  const service = new BackupService(
    historyRepo as unknown as Repository<BackupHistory>,
    storage as unknown as LocalBackupStorageService,
    dumpStrategy as unknown as PgDumpStrategy,
    restoreStrategy as unknown as PgRestoreStrategy,
    configService,
    dataSource as unknown as DataSource,
    logger,
  );

  return {
    service,
    historyRepo,
    storage,
    dumpStrategy,
    restoreStrategy,
    dataSource,
    queryRunner,
  };
}

describe("BackupService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("records a successful backup with duration, size, and lock lifecycle", async () => {
    const ctx = makeContext();
    const result = await ctx.service.createBackup("manual");

    expect(result.status).toBe(BackupStatus.SUCCESS);
    expect(ctx.historyRepo.update).toHaveBeenCalledWith(
      "history-1",
      expect.objectContaining({
        status: BackupStatus.SUCCESS,
        fileSize: "4096",
      }),
    );
    expect(ctx.queryRunner.query).toHaveBeenCalledWith(
      expect.stringContaining("pg_try_advisory_lock"),
      expect.any(Array),
    );
    expect(ctx.queryRunner.query).toHaveBeenCalledWith(
      expect.stringContaining("pg_advisory_unlock"),
      expect.any(Array),
    );
    expect(ctx.queryRunner.release).toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(
      expect.objectContaining({ event: "backup.completed" }),
    );
  });

  it("records a failed backup, deletes incomplete file, and releases the lock", async () => {
    const ctx = makeContext();
    ctx.dumpStrategy.run.mockRejectedValue(
      new Error("pg_dump exited with code 1"),
    );

    await expect(ctx.service.createBackup()).rejects.toThrow(/pg_dump/);
    expect(ctx.historyRepo.update).toHaveBeenCalledWith(
      "history-1",
      expect.objectContaining({
        status: BackupStatus.FAILED,
        errorMessage: expect.stringContaining("pg_dump"),
      }),
    );
    expect(ctx.storage.delete).toHaveBeenCalledWith(
      "backup-20261224-020000-123.dump",
    );
    expect(ctx.queryRunner.query).toHaveBeenCalledWith(
      expect.stringContaining("pg_advisory_unlock"),
      expect.any(Array),
    );
  });

  it("rejects overlapping backups within the same process", async () => {
    const ctx = makeContext();
    let resolveDump: (v: any) => void = () => undefined;
    ctx.dumpStrategy.run.mockImplementation(
      () =>
        new Promise((r) => {
          resolveDump = r;
        }),
    );

    const first = ctx.service.triggerBackup("manual");
    await new Promise((r) => setImmediate(r));
    await expect(ctx.service.triggerBackup("manual")).rejects.toThrow(
      BadRequestException,
    );
    resolveDump({
      filename: "backup-20261224-020000-123.dump",
      filePath: "/backups/backup-20261224-020000-123.dump",
      fileSize: 4096,
      startedAt: new Date(),
      completedAt: new Date(),
      durationMs: 10,
    });
    await first;
  });

  it("rejects backups when the distributed advisory lock is not acquired", async () => {
    const ctx = makeContext({ pgLockResult: false });
    await expect(ctx.service.createBackup("scheduled")).rejects.toThrow(
      BadRequestException,
    );
    expect(ctx.dumpStrategy.run).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "backup.lock_rejected" }),
    );
  });

  it("applies retention policy and preserves the latest successful backup", async () => {
    const ctx = makeContext({ retentionDays: 7 });
    const old = "backup-20200101-020000-001.dump";
    const latest = "backup-20261224-020000-123.dump";
    ctx.storage.listBackupFiles.mockResolvedValue([old, latest]);
    ctx.historyRepo.find.mockResolvedValue([
      { filename: latest, status: BackupStatus.SUCCESS },
    ]);

    const { deleted } = await ctx.service.cleanupOldBackups();
    expect(deleted).toEqual([old]);
    expect(ctx.storage.delete).toHaveBeenCalledTimes(1);
    expect(ctx.storage.delete).toHaveBeenCalledWith(old);
  });

  it("never deletes files referenced by PENDING or RUNNING backups", async () => {
    const ctx = makeContext();
    const name = "backup-20200101-020000-001.dump";
    ctx.storage.listBackupFiles.mockResolvedValue([name]);
    ctx.historyRepo.count.mockResolvedValue(1);

    const { deleted } = await ctx.service.cleanupOldBackups();
    expect(deleted).toEqual([]);
    expect(ctx.storage.delete).not.toHaveBeenCalled();
  });

  it("isolates cleanup failures via cleanupOldBackupsSafe", async () => {
    const ctx = makeContext();
    ctx.storage.listBackupFiles.mockRejectedValue(new Error("disk error"));
    await expect(ctx.service.cleanupOldBackupsSafe()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ event: "backup.cleanup_failed" }),
    );
  });

  it("validates restore confirmation, target database existence, and refuses primary DB", async () => {
    const ctx = makeContext();
    const dto = {
      targetDatabase: "restore_db",
      confirm: "CONFIRM",
      clean: false,
    };
    ctx.historyRepo.findOne.mockResolvedValue({
      id: "history-1",
      status: BackupStatus.SUCCESS,
      filename: "backup-20261224-020000-123.dump",
    });

    await expect(
      ctx.service.restoreBackup("history-1", { ...dto, confirm: "WRONG" }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      ctx.service.restoreBackup("history-1", {
        ...dto,
        targetDatabase: "production_db",
      }),
    ).rejects.toThrow(BadRequestException);
    ctx.dataSource.query.mockResolvedValue([]);
    await expect(ctx.service.restoreBackup("history-1", dto)).rejects.toThrow(
      BadRequestException,
    );

    ctx.dataSource.query.mockResolvedValue([{ "?column?": 1 }]);
    const result = await ctx.service.restoreBackup("history-1", dto);
    expect(result.targetDatabase).toBe("restore_db");
    expect(ctx.restoreStrategy.run).toHaveBeenCalledTimes(1);
  });

  it("rejects downloads for failed or missing backups", async () => {
    const ctx = makeContext();
    ctx.historyRepo.findOne.mockResolvedValue({
      id: "history-1",
      status: BackupStatus.FAILED,
      filename: "backup-20261224-020000-123.dump",
    });
    await expect(ctx.service.getDownloadPath("history-1")).rejects.toThrow(
      BadRequestException,
    );

    ctx.historyRepo.findOne.mockResolvedValue({
      id: "history-1",
      status: BackupStatus.SUCCESS,
      filename: "backup-20261224-020000-123.dump",
    });
    ctx.storage.exists.mockResolvedValue(false);
    await expect(ctx.service.getDownloadPath("history-1")).rejects.toThrow(
      NotFoundException,
    );
  });

  it("returns NotFoundException for unknown backup id", async () => {
    const ctx = makeContext();
    await expect(ctx.service.getBackup("does-not-exist")).rejects.toThrow(
      NotFoundException,
    );
  });
});
