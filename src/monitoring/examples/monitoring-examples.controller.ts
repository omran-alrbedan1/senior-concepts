import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  LoggerService,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import * as Sentry from '@sentry/nestjs';
import { MonitoringService } from '../monitoring.service';
import { MonitoredJobService } from '../monitored-job.service';
import { MonitoringExamplesGuard } from '../guards/monitoring-examples.guard';

@Controller('monitoring-examples')
@UseGuards(MonitoringExamplesGuard)
export class MonitoringExamplesController {
  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly monitoredJobService: MonitoredJobService,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @Inject(WINSTON_MODULE_NEST_PROVIDER)
    private readonly logger: LoggerService,
  ) {}

  @Get('test-error')
  testError(): never {
    throw new Error('Sentry monitoring test exception');
  }

  @Get('http-500')
  http500(): never {
    throw new HttpException('Simulated server failure', HttpStatus.INTERNAL_SERVER_ERROR);
  }

  @Get('manual-capture')
  manualCapture(): { captured: boolean } {
    this.monitoringService.addBreadcrumb({
      category: 'monitoring.example',
      message: 'Manual capture requested',
      level: 'info',
      data: { endpoint: 'manual-capture', Authorization: 'Bearer secret-should-be-filtered' },
    });
    const eventId = this.monitoringService.captureException(
      new Error('Manual exception capture example'),
      {
        tags: { example: 'manual-capture', component: 'monitoring' },
        extra: {
          password: 'never-send-this',
          safeDetail: 'correlation-id-123',
        },
      },
    );
    this.monitoringService.captureMessage('Manual message capture example', 'info', {
      tags: { example: 'manual-message' },
    });
    return { captured: Boolean(eventId) };
  }

  @Get('slow-operation')
  async slowOperation(
    @Query('delayMs') delayMs?: string,
  ): Promise<{ durationMs: number; spans: number }> {
    const parsed = delayMs ? Number(delayMs) : 600;
    const duration = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 50), 3000)
      : 600;

    return this.monitoringService.traceOperation(
      {
        name: 'example.slow_operation',
        op: 'example',
        attributes: { 'example.delay_ms': duration, Authorization: 'Bearer redact-me' },
      },
      async () => {
        await this.monitoringService.traceOperation(
          { name: 'example.compute_step', op: 'compute' },
          async () => {
            await this.delay(Math.round(duration / 2));
          },
        );
        await this.monitoringService.traceOperation(
          { name: 'example.io_step', op: 'example.io' },
          async () => {
            await this.delay(Math.round(duration / 2));
          },
        );
        return { durationMs: duration, spans: 3 };
      },
    );
  }

  @Get('db-trace')
  async dbTrace(): Promise<{ version: string }> {
    return this.monitoringService.traceOperation(
      { name: 'example.database_check', op: 'db.query' },
      async () => {
        const rows = await this.dataSource.query('SELECT version() AS version');
        return { version: String(rows[0]?.version ?? 'unknown') };
      },
    );
  }

  @Get('cron-checkin')
  async cronCheckin(
    @Query('outcome') outcome?: string,
  ): Promise<{ monitorSlug: string; outcome: 'ok' | 'error' }> {
    const selected: 'ok' | 'error' = outcome === 'error' ? 'error' : 'ok';
    try {
      return await this.monitoredJobService.runManualCheckIn(selected);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn({
        message: 'Manual cron check-in reported failure',
        event: 'monitoring.checkin_error',
        error: message,
      });
      return { monitorSlug: 'monitoring-manual-checkin', outcome: 'error' };
    }
  }

  @Get('active-trace')
  activeTrace(): { hasActiveSpan: boolean; traceId?: string } {
    const span = Sentry.getActiveSpan();
    if (!span) {
      return { hasActiveSpan: false };
    }
    return {
      hasActiveSpan: true,
      traceId: span.spanContext().traceId,
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
