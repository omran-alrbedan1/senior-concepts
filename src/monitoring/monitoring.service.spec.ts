import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/nestjs';
import type { Configuration } from '../config/configuration';
import { MonitoringService } from './monitoring.service';

jest.mock('@sentry/nestjs', () => ({
  captureException: jest.fn(() => 'event-id'),
  captureMessage: jest.fn(() => 'message-id'),
  addBreadcrumb: jest.fn(),
  setUser: jest.fn(),
  startSpan: jest.fn((_options, callback) => callback()),
  withMonitor: jest.fn((_slug, callback) => callback()),
  withScope: jest.fn((callback) =>
    callback({
      setTag: jest.fn(),
      setExtras: jest.fn(),
    }),
  ),
}));

describe('MonitoringService', () => {
  const sentry = Sentry as jest.Mocked<typeof Sentry>;

  function createService(enabled: boolean): MonitoringService {
    const configService = {
      get: jest.fn().mockReturnValue({ enabled }),
    } as unknown as ConfigService<Configuration, true>;
    return new MonitoringService(configService);
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not call Sentry when monitoring is disabled', async () => {
    const service = createService(false);

    expect(service.captureException(new Error('x'))).toBeUndefined();
    expect(service.captureMessage('x')).toBeUndefined();
    service.addBreadcrumb({ message: 'x' });
    service.setSafeUserContext('user-1');
    service.traceOperation({ name: 'op' }, () => 'value');
    await expect(
      service.runMonitoredJob('slug', { schedule: { type: 'crontab', value: '* * * * *' } }, () => 'ok'),
    ).resolves.toBe('ok');

    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.captureMessage).not.toHaveBeenCalled();
    expect(sentry.addBreadcrumb).not.toHaveBeenCalled();
    expect(sentry.setUser).not.toHaveBeenCalled();
    expect(sentry.startSpan).not.toHaveBeenCalled();
    expect(sentry.withMonitor).not.toHaveBeenCalled();
  });

  it('captures exceptions with sanitized tags and extra context', () => {
    const service = createService(true);
    const scope = { setTag: jest.fn(), setExtras: jest.fn() };
    (sentry.withScope as unknown as jest.Mock).mockImplementation((callback) =>
      callback(scope),
    );

    const id = service.captureException(new Error('boom'), {
      tags: { component: 'billing', apiToken: 'secret' },
      extra: { password: 'secret', correlationId: 'abc' },
    });

    expect(id).toBe('event-id');
    expect(scope.setTag).toHaveBeenCalledWith('component', 'billing');
    expect(scope.setTag).toHaveBeenCalledWith('apiToken', '[Filtered]');
    expect(scope.setExtras).toHaveBeenCalledWith({
      password: '[Filtered]',
      correlationId: 'abc',
    });
    expect(sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
      mechanism: { handled: true, type: 'manual' },
    });
  });

  it('redacts sensitive strings in manually captured messages', () => {
    const service = createService(true);
    service.captureMessage('Bearer my-token leaked', 'warning');

    expect(sentry.captureMessage).toHaveBeenCalledWith('[Filtered] leaked', 'warning');
  });

  it('sanitizes breadcrumbs before forwarding them', () => {
    const service = createService(true);
    service.addBreadcrumb({
      category: 'http',
      message: 'Bearer abc',
      data: { authorization: 'Bearer abc', route: '/backups' },
    });

    expect(sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'http',
      message: '[Filtered]',
      data: { authorization: '[Filtered]', route: '/backups' },
    });
  });

  it('sets only opaque user identifiers', () => {
    const service = createService(true);
    service.setSafeUserContext('opaque-id-1');
    expect(sentry.setUser).toHaveBeenCalledWith({ id: 'opaque-id-1' });

    service.setSafeUserContext('someone@example.com');
    expect(sentry.setUser).toHaveBeenLastCalledWith(null);
  });

  it('sanitizes span attributes in custom operations', () => {
    const service = createService(true);
    const result = service.traceOperation(
      {
        name: 'backup.run',
        op: 'backup',
        attributes: { password: 'secret', 'backup.mode': 'scheduled' },
      },
      () => 42,
    );

    expect(result).toBe(42);
    expect(sentry.startSpan).toHaveBeenCalledWith(
      {
        name: 'backup.run',
        op: 'backup',
        attributes: { password: '[Filtered]', 'backup.mode': 'scheduled' },
      },
      expect.any(Function),
    );
  });

  it('delegates cron jobs to Sentry.withMonitor when enabled', async () => {
    const service = createService(true);
    const config = { schedule: { type: 'crontab' as const, value: '*/5 * * * *' } };

    await expect(
      service.runMonitoredJob('my-job', config, async () => 'done'),
    ).resolves.toBe('done');
    expect(sentry.withMonitor).toHaveBeenCalledWith(
      'my-job',
      expect.any(Function),
      config,
    );
  });
});
