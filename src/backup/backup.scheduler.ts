import {
  Inject,
  Injectable,
  LoggerService,
  OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SchedulerRegistry } from "@nestjs/schedule";
import { CronJob } from "cron";
import { WINSTON_MODULE_NEST_PROVIDER } from "nest-winston";
import { Configuration } from "../config/configuration";
import { BackupService } from "./backup.service";

@Injectable()
export class BackupScheduler implements OnModuleInit {
  private readonly jobName = "database-backup";

  constructor(
    private readonly backupService: BackupService,
    private readonly configService: ConfigService<Configuration, true>,
    private readonly schedulerRegistry: SchedulerRegistry,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  onModuleInit(): void {
    const cfg = this.configService.get("backup", { infer: true });
    if (!cfg.enabled) {
      this.logger.log({
        message: "Backup scheduler disabled (BACKUP_ENABLED=false)",
        event: "backup.scheduler_disabled",
      });
      return;
    }

    const job = new CronJob(
      cfg.cron,
      () => {
        void this.handleScheduledBackup();
      },
      null,
      false,
      cfg.timezone,
    );

    this.schedulerRegistry.addCronJob(this.jobName, job);
    job.start();
    this.logger.log({
      message: "Backup scheduler registered",
      event: "backup.scheduler_registered",
      cron: cfg.cron,
      timezone: cfg.timezone,
    });
  }

  async handleScheduledBackup(): Promise<void> {
    this.logger.log({
      message: "Scheduled backup triggered",
      event: "backup.scheduled_trigger",
    });
    try {
      await this.backupService.createBackup("scheduled");
    } catch (error) {
      // createBackup already logs; avoid crashing the scheduler
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({
        message: "Scheduled backup run ended with error",
        event: "backup.scheduled_error",
        error: message,
      });
    }
  }
}
