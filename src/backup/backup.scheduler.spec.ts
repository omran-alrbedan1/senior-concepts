import { ConfigService } from "@nestjs/config";
import { Configuration } from "../config/configuration";
import { SchedulerRegistry } from "@nestjs/schedule";
import { LoggerService } from "@nestjs/common";

import { BackupScheduler } from "./backup.scheduler";
import { BackupService } from "./backup.service";

const logger = {
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
} as unknown as LoggerService;

describe("BackupScheduler", () => {
  const backupService = { createBackup: jest.fn() } as unknown as BackupService;
  const jobs: Array<{ stop: () => void }> = [];
  const schedulerRegistry = {
    addCronJob: jest.fn((_name: string, job: { stop: () => void }) => {
      jobs.push(job);
    }),
  };

  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    while (jobs.length) jobs.pop()?.stop();
  });

  function makeScheduler(cfg: Record<string, unknown>) {
    const config = { get: () => cfg } as unknown as ConfigService<
      Configuration,
      true
    >;
    return new BackupScheduler(
      backupService,
      config,
      schedulerRegistry as unknown as SchedulerRegistry,
      logger,
    );
  }

  it("registers a cron job when enabled and skips when disabled", () => {
    const enabled = makeScheduler({
      enabled: true,
      cron: "0 2 * * *",
      timezone: "UTC",
    });
    enabled.onModuleInit();
    expect(schedulerRegistry.addCronJob).toHaveBeenCalledTimes(1);

    schedulerRegistry.addCronJob.mockClear();
    const disabled = makeScheduler({
      enabled: false,
      cron: "0 2 * * *",
      timezone: "UTC",
    });
    disabled.onModuleInit();
    expect(schedulerRegistry.addCronJob).not.toHaveBeenCalled();
  });

  it("runs scheduled backup and swallows errors so the scheduler stays alive", async () => {
    const scheduler = makeScheduler({
      enabled: false,
      cron: "0 2 * * *",
      timezone: "UTC",
    });
    (backupService.createBackup as jest.Mock).mockResolvedValueOnce({
      id: "1",
    });
    await scheduler.handleScheduledBackup();
    expect(backupService.createBackup).toHaveBeenCalledWith("scheduled");

    (backupService.createBackup as jest.Mock).mockRejectedValueOnce(
      new Error("db down"),
    );
    await expect(scheduler.handleScheduledBackup()).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "backup.scheduled_error" }),
    );
  });
});
