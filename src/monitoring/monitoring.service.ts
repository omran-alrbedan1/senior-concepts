import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/nestjs';
import type { SpanAttributes } from '@sentry/core';
import { Configuration } from '../config/configuration';
import {
  redactSensitiveStrings,
  sanitizeBreadcrumb,
  scrubSensitiveData,
  toSafeUserContext,
} from './privacy';

export interface MonitoringContext {
  tags?: Record<string, string | number | boolean>;
  extra?: Record<string, unknown>;
}

export interface MonitoringSpanOptions {
  name: string;
  op?: string;
  attributes?: SpanAttributes;
}

export interface MonitoredJobConfig {
  schedule:
    | { type: 'crontab'; value: string }
    | { type: 'interval'; value: number; unit: 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year' };
  checkinMargin?: number;
  maxRuntime?: number;
  timezone?: string;
  failureIssueThreshold?: number;
  recoveryThreshold?: number;
}

@Injectable()
export class MonitoringService {
  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {}

  get enabled(): boolean {
    return this.configService.get('sentry', { infer: true }).enabled;
  }

  captureException(
    exception: unknown,
    context: MonitoringContext = {},
  ): string | undefined {
    if (!this.enabled) {
      return undefined;
    }
    return Sentry.withScope((scope) => {
      this.applyContext(scope, context);
      return Sentry.captureException(exception, {
        mechanism: { handled: true, type: 'manual' },
      });
    });
  }

  captureMessage(
    message: string,
    level: Sentry.SeverityLevel = 'info',
    context: MonitoringContext = {},
  ): string | undefined {
    if (!this.enabled) {
      return undefined;
    }
    return Sentry.withScope((scope) => {
      this.applyContext(scope, context);
      return Sentry.captureMessage(redactSensitiveStrings(message), level);
    });
  }

  addBreadcrumb(breadcrumb: Sentry.Breadcrumb): void {
    if (!this.enabled) {
      return;
    }
    const sanitized = sanitizeBreadcrumb({ ...breadcrumb });
    if (sanitized) {
      Sentry.addBreadcrumb(sanitized);
    }
  }

  setSafeUserContext(id: unknown): void {
    if (!this.enabled) {
      return;
    }
    const safeUser = toSafeUserContext(id);
    Sentry.setUser(safeUser ?? null);
  }

  traceOperation<T>(
    options: MonitoringSpanOptions,
    callback: () => T,
  ): T {
    if (!this.enabled) {
      return callback();
    }
    return Sentry.startSpan(
      {
        name: options.name,
        op: options.op,
        attributes: scrubSensitiveData<Record<string, unknown>>(
          options.attributes ?? {},
        ) as SpanAttributes,
      },
      callback,
    );
  }

  async runMonitoredJob<T>(
    slug: string,
    config: MonitoredJobConfig,
    callback: () => T | Promise<T>,
  ): Promise<Awaited<T>> {
    if (!this.enabled) {
      return await callback();
    }
    return await Sentry.withMonitor(slug, callback, config);
  }

  private applyContext(scope: Sentry.Scope, context: MonitoringContext): void {
    if (context.tags) {
      const tags = scrubSensitiveData(context.tags);
      for (const [key, value] of Object.entries(tags)) {
        scope.setTag(key, String(value));
      }
    }
    if (context.extra) {
      scope.setExtras(scrubSensitiveData(context.extra));
    }
  }
}
