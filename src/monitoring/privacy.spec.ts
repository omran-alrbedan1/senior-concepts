import type { ErrorEvent, StreamedSpanJSON } from '@sentry/core';
import {
  REDACTED,
  redactSensitiveStrings,
  redactUrlQuery,
  sanitizeBreadcrumb,
  sanitizeEvent,
  sanitizeSpan,
  scrubSensitiveData,
  toSafeUserContext,
} from './privacy';

function makeEvent(): ErrorEvent {
  return {
    type: undefined,
    message: 'Authorization: Bearer abc123 failed',
    user: { id: 'user-123', email: 'user@example.com', ip_address: '1.2.3.4' },
    request: {
      method: 'POST',
      url: 'https://api.example.com/backups?token=secret-value',
      query_string: { token: 'secret-value' },
      headers: { authorization: 'Bearer abc123' },
      cookies: { session: 'sensitive-cookie' },
      data: { password: 'top-secret' },
    },
    tags: { 'http.status_code': '500', api_key: 'leak-me' },
    extra: { nested: { refreshToken: 'leak', safe: 'ok' }, dbPassword: 'db-secret' },
    contexts: {
      response: { status_code: 500, body: 'secret-body', headers: { authorization: 'Bearer x' } },
      custom: { accessToken: 'xyz', region: 'eu' },
    },
    breadcrumbs: [
      {
        category: 'http',
        message: 'Bearer abc123',
        data: { url: 'https://api.example.com?key=secret', cookie: 'sid=123' },
      },
    ],
    exception: {
      values: [
        {
          type: 'Error',
          value: 'Connection string postgres://user:pass@localhost:5432/db failed',
          stacktrace: {
            frames: [{ filename: 'app.ts', lineno: 10, function: 'run', vars: { password: 'p', safe: 1 } }],
          },
        },
      ],
    },
  };
}

describe('Sentry privacy sanitizers', () => {
  it('redacts credentials in free-form strings and URLs', () => {
    expect(redactSensitiveStrings('Bearer super.secret.token')).toBe(REDACTED);
    expect(redactSensitiveStrings('postgres://u:p@localhost:5432/db')).toBe(REDACTED);
    expect(redactUrlQuery('https://api.example.com/backups?token=abc&x=1')).toBe(
      'https://api.example.com/backups',
    );
  });

  it('recursively scrubs sensitive keys while keeping safe data', () => {
    expect(
      scrubSensitiveData({
        username: 'alice',
        password: 'secret',
        nested: [{ accessToken: 'tok', id: 7 }],
      }),
    ).toEqual({
      username: 'alice',
      password: REDACTED,
      nested: [{ accessToken: REDACTED, id: 7 }],
    });
  });

  it('strips sensitive request data from events and keeps safe metadata', () => {
    const sanitized = sanitizeEvent(makeEvent());

    expect(sanitized.user).toEqual({ id: 'user-123' });
    expect(sanitized.request?.url).toBe('https://api.example.com/backups');
    expect(sanitized.request?.method).toBe('POST');
    expect(sanitized.request?.headers).toBeUndefined();
    expect(sanitized.request?.cookies).toBeUndefined();
    expect(sanitized.request?.data).toBeUndefined();
    expect(sanitized.request?.query_string).toBeUndefined();
    expect(sanitized.message).not.toContain('abc123');
    expect(sanitized.tags).toEqual({ 'http.status_code': '500', api_key: REDACTED });
    expect(sanitized.extra).toEqual({
      nested: { refreshToken: REDACTED, safe: 'ok' },
      dbPassword: REDACTED,
    });
  });

  it('removes non-opaque user context', () => {
    const event = makeEvent();
    event.user = { email: 'user@example.com', ip_address: '1.2.3.4' };
    expect(sanitizeEvent(event).user).toBeUndefined();
  });

  it('sanitizes context bodies, breadcrumbs and exception frames', () => {
    const sanitized = sanitizeEvent(makeEvent());
    const response = sanitized.contexts?.response as Record<string, unknown>;
    expect(response.body).toBeUndefined();
    expect(response.headers).toBeUndefined();
    expect(sanitized.contexts?.custom).toEqual({
      accessToken: REDACTED,
      region: 'eu',
    });
    expect(sanitized.breadcrumbs?.[0].message).toBe(REDACTED);
    expect(sanitized.breadcrumbs?.[0].data).toEqual({
      url: 'https://api.example.com',
      cookie: REDACTED,
    });
    expect(sanitized.exception?.values?.[0].value).toBe(
      `Connection string ${REDACTED} failed`,
    );
    expect(sanitized.exception?.values?.[0].stacktrace?.frames?.[0].vars).toEqual({
      password: REDACTED,
      safe: 1,
    });
  });

  it('scrubs span attributes but preserves SQL statement text', () => {
    const span: StreamedSpanJSON = {
      trace_id: 'a'.repeat(32),
      span_id: 'b'.repeat(16),
      name: 'GET /backups',
      start_timestamp: 1,
      status: 'ok',
      is_segment: false,
      attributes: {
        'url.full': 'https://api.example.com/backups?token=abc',
        authorization: 'Bearer very-secret',
        'db.system': 'postgresql',
        'db.query.text': 'SELECT * FROM backup_history WHERE id = $1',
        'http.status_code': 200,
      },
    };

    const sanitized = sanitizeSpan(span);
    expect(sanitized.attributes['url.full']).toBe('https://api.example.com/backups');
    expect(sanitized.attributes.authorization).toBe(REDACTED);
    expect(sanitized.attributes['db.query.text']).toBe(
      'SELECT * FROM backup_history WHERE id = $1',
    );
    expect(sanitized.attributes['http.status_code']).toBe(200);
  });

  it('sanitizes breadcrumb payloads', () => {
    const breadcrumb = sanitizeBreadcrumb({
      category: 'default',
      message: 'Bearer token used',
      data: { authorization: 'Bearer abc', note: 'fine' },
    });
    expect(breadcrumb?.message).toBe(`${REDACTED} used`);
    expect(breadcrumb?.data).toEqual({ authorization: REDACTED, note: 'fine' });
  });

  it('only allows opaque non-PII user identifiers', () => {
    expect(toSafeUserContext('usr_123-abc')).toEqual({ id: 'usr_123-abc' });
    expect(toSafeUserContext('user@example.com')).toBeUndefined();
    expect(toSafeUserContext('')).toBeUndefined();
    expect(toSafeUserContext(123)).toBeUndefined();
  });
});
