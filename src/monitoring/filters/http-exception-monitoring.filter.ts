import { ArgumentsHost, Catch, HttpException, HttpStatus } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import * as Sentry from '@sentry/nestjs';
import { MonitoringService } from '../monitoring.service';
import { redactUrlQuery } from '../privacy';

interface RequestLike {
  method?: string;
  url?: string;
  route?: { path?: string };
}

@Catch(HttpException)
export class HttpExceptionMonitoringFilter extends BaseExceptionFilter {
  constructor(private readonly monitoringService: MonitoringService) {
    super();
  }

  catch(exception: HttpException, host: ArgumentsHost): void {
    if (
      this.monitoringService.enabled &&
      host.getType() === 'http' &&
      exception.getStatus() >= HttpStatus.INTERNAL_SERVER_ERROR
    ) {
      const request = host.switchToHttp().getRequest<RequestLike>();
      Sentry.withScope((scope) => {
        scope.setTag('http.status_code', String(exception.getStatus()));
        if (request?.method) {
          scope.setTag('http.method', request.method);
        }
        if (request?.route?.path) {
          scope.setTag('http.route', request.route.path);
        } else if (request?.url) {
          scope.setTag('http.route', redactUrlQuery(request.url));
        }
        scope.setExtra('exception.name', exception.name);
        Sentry.captureException(exception, {
          mechanism: { handled: true, type: 'nestjs.http_exception' },
        });
      });
    }
    super.catch(exception, host);
  }
}
