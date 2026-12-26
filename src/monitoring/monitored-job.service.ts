import { Inject, Injectable, LoggerService } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SentryCron } from '@sentry/nestjs';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { MonitoringService } from './monitoring.service';

@Injectable()
export class MonitoredJobService {
  private readonly slug = 'monitoring-heartbeat';
  private readonly schedule = '*/5 * * * *';

  constructor(
    private readonly monitoringService: MonitoringService,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  @Cron('*/5 * * * *', { name: 'monitoring-heartbeat', timeZone: 'UTC' })
  @SentryCron('monitoring-heartbeat', {
    schedule: { type: 'crontab', value: '*/5 * * * *' },
    checkinMargin: 2,
    maxRuntime: 3,
    timezone: 'UTC',
    failureIssueThreshold: 1,
    recoveryThreshold: 1,
  })
  handleHeartbeat(): void {
    this.logger.log({
      message: 'Monitored heartbeat executed',
      event: 'monitoring.heartbeat',
    });
    this.monitoringService.traceOperation(
      { name: 'monitoring.heartbeat', op: 'job' },
      () =>
        this.monitoringService.captureMessage('Monitored heartbeat completed', 'info', {
          tags: { job: this.slug },
        }),
    );
  }

  async runManualCheckIn(
    outcome: 'ok' | 'error',
  ): Promise<{ monitorSlug: string; outcome: 'ok' | 'error' }> {
    const monitorSlug = 'monitoring-manual-checkin';
    await this.monitoringService.runMonitoredJob(
      monitorSlug,
      {
        schedule: { type: 'crontab', value: this.schedule },
        checkinMargin: 2,
        maxRuntime: 3,
        timezone: 'UTC',
        failureIssueThreshold: 1,
        recoveryThreshold: 1,
      },
      async () => {
        if (outcome === 'error') {
          throw new Error('Simulated monitored job failure');
        }
        this.logger.log({
          message: 'Manual monitored check-in succeeded',
          event: 'monitoring.checkin_ok',
          monitorSlug,
        });
      },
    );
    return { monitorSlug, outcome };
  }
}
