import type { Breadcrumb, ErrorEvent, StreamedSpanJSON } from '@sentry/core';

export const REDACTED = '[Filtered]';

const SENSITIVE_KEY_PATTERN =
  /(authorization|auth|token|secret|password|passwd|pwd|credential|cookie|session|api[-_]?key|private[-_]?key|jwt|bearer|sso|saml|csrf|xsrf|connection[-_]?string|database[-_]?url|db[-_]?url)/i;

const SENSITIVE_VALUE_PATTERN =
  /(Bearer\s+[A-Za-z0-9._~+/=-]+|(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s"']+)/gi;

const URL_ATTRIBUTE_KEYS = new Set([
  'url.full',
  'url.path',
  'http.url',
  'http.target',
  'url.query',
]);

const SAFE_USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

export function redactSensitiveStrings(value: string): string {
  return value.replace(SENSITIVE_VALUE_PATTERN, REDACTED);
}

export function redactUrlQuery(value: string): string {
  const queryIndex = value.indexOf('?');
  return queryIndex === -1 ? redactSensitiveStrings(value) : redactSensitiveStrings(value.slice(0, queryIndex));
}

export function scrubSensitiveData<T>(value: T, depth = 0): T {
  if (depth > 5) {
    return REDACTED as T;
  }
  if (typeof value === 'string') {
    return redactSensitiveStrings(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSensitiveData(item, depth + 1)) as T;
  }
  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : scrubSensitiveData(entry, depth + 1);
    }
    return result as T;
  }
  return value;
}

export function sanitizeEvent(event: ErrorEvent): ErrorEvent {
  if (event.user) {
    const safeId = typeof event.user.id === 'string' && SAFE_USER_ID_PATTERN.test(event.user.id) ? event.user.id : undefined;
    if (safeId) {
      event.user = { id: safeId };
    } else {
      delete event.user;
    }
  }

  if (event.request) {
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    if (typeof event.request.url === 'string') {
      event.request.url = redactUrlQuery(event.request.url);
    }
  }

  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((breadcrumb) => sanitizeBreadcrumb(breadcrumb))
      .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
  }

  if (event.contexts) {
    const contexts = scrubSensitiveData(event.contexts);
    if (contexts.response && typeof contexts.response === 'object') {
      delete (contexts.response as Record<string, unknown>).body;
      delete (contexts.response as Record<string, unknown>).headers;
    }
    event.contexts = contexts;
  }

  if (event.extra) {
    event.extra = scrubSensitiveData(event.extra);
  }

  if (event.tags) {
    event.tags = scrubSensitiveData(event.tags);
  }

  if (event.message) {
    event.message = redactSensitiveStrings(event.message);
  }

  if (event.logentry?.message) {
    event.logentry.message = redactSensitiveStrings(event.logentry.message);
  }

  if (event.exception?.values) {
    for (const exception of event.exception.values) {
      if (exception.value) {
        exception.value = redactSensitiveStrings(exception.value);
      }
      if (exception.stacktrace?.frames) {
        for (const frame of exception.stacktrace.frames) {
          if (frame.vars) {
            frame.vars = scrubSensitiveData(frame.vars);
          }
        }
      }
    }
  }

  return event;
}

export function sanitizeBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.data) {
    breadcrumb.data = scrubSensitiveData(breadcrumb.data);
    for (const key of ['url', 'url.full', 'http.url']) {
      const value = breadcrumb.data[key];
      if (typeof value === 'string') {
        breadcrumb.data[key] = redactUrlQuery(value);
      }
    }
  }
  if (breadcrumb.message) {
    breadcrumb.message = redactSensitiveStrings(breadcrumb.message);
  }
  return breadcrumb;
}

export function sanitizeSpan(span: StreamedSpanJSON): StreamedSpanJSON {
  for (const [key, value] of Object.entries(span.attributes)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      span.attributes[key] = REDACTED;
    } else if (URL_ATTRIBUTE_KEYS.has(key) && typeof value === 'string') {
      span.attributes[key] = redactUrlQuery(value);
    } else if (typeof value === 'string') {
      span.attributes[key] = redactSensitiveStrings(value);
    }
  }
  return span;
}

export function toSafeUserContext(id: unknown): { id: string } | undefined {
  return typeof id === 'string' && SAFE_USER_ID_PATTERN.test(id) ? { id } : undefined;
}
