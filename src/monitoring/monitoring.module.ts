import { DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { SentryModule, SentryGlobalFilter } from '@sentry/nestjs/setup';
import { LoggingModule } from '../logging/logging.module';
import { MonitoringExamplesController } from './examples/monitoring-examples.controller';
import { HttpExceptionMonitoringFilter } from './filters/http-exception-monitoring.filter';
import { MonitoringExamplesGuard } from './guards/monitoring-examples.guard';
import { MonitoredJobService } from './monitored-job.service';
import { MonitoringService } from './monitoring.service';

@Module({})
export class MonitoringModule {
  static forRoot(): DynamicModule {
    return {
      module: MonitoringModule,
      imports: [SentryModule.forRoot(), LoggingModule],
      controllers: [MonitoringExamplesController],
      providers: [
        MonitoringService,
        MonitoredJobService,
        MonitoringExamplesGuard,
        { provide: APP_FILTER, useClass: SentryGlobalFilter },
        { provide: APP_FILTER, useClass: HttpExceptionMonitoringFilter },
      ],
      exports: [MonitoringService],
    };
  }
}
