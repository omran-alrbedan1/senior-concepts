# Sentry Monitoring and Observability (Independent Concept)

A production-oriented Sentry monitoring subsystem built with `@sentry/nestjs`, `@sentry/profiling-node`, the existing NestJS + ConfigModule/Joi + TypeORM/PostgreSQL + `@nestjs/schedule` + Winston infrastructure.

This branch (`monitoring-sentry`) is intentionally independent: it does **not** depend on authentication, authorization, multi-tenancy, cron-jobs, database-indexing, or database-backup feature code. The only shared pieces are fundamental infrastructure (ConfigModule + Joi, TypeORM root connection, root Docker Compose, and Winston logging).

Official documentation used:

- https://docs.sentry.io/platforms/javascript/guides/nestjs/
- https://docs.sentry.io/platforms/javascript/guides/nestjs/configuration/options/
- https://docs.sentry.io/platforms/javascript/guides/nestjs/crons/
- https://docs.sentry.io/platforms/javascript/guides/nestjs/configuration/integrations/postgres/

---

## 1. Fundamentals: Error vs Performance vs Distributed Tracing vs Logging

| Discipline | Question it answers | Example in this project |
|---|---|---|
| Error monitoring | "What broke, where, and how often?" | Uncaught exception in `/monitoring-examples/test-error`, 500 HTTP exception, manual `captureException` |
| Performance monitoring | "What is slow?" | Slow endpoint spans, PostgreSQL query spans, continuous profiling |
| Distributed tracing | "How do spans across services relate?" | HTTP request → custom `backup.run` span → `SELECT version()` DB span sharing one `trace_id` |
| Structured logging | "What happened in my own process?" | Winston JSON logs (`backup.started`, `monitoring.example`) retained as-is |
| Cron monitoring | "Did my scheduled job run on time?" | `@SentryCron` check-ins for `monitoring-heartbeat` |

**Logging is not monitoring.** Winston records local events with levels and rotation; Sentry aggregates errors, performance data, and check-ins across instances and correlates them with releases. This implementation keeps Winston untouched and adds Sentry alongside it.

A **trace** is a tree of **spans**. The root span represents the incoming HTTP request; each child span represents nested work (e.g. a function or a SQL query). **Parent/child** links form the tree; **context propagation** carries `trace_id`/`parent_span_id` across process boundaries via headers (`sentry-trace`, `baggage`) in `@sentry/nestjs` HTTP integrations. OpenTelemetry DB instrumentation attaches query spans as children of the active request span.

**Sampling** controls volume: `tracesSampleRate` decides which traces are kept (0 = none, 1 = all), and `profileSessionSampleRate` decides profiling participation. Always keep error capture at 100% and tune trace/profile sampling for cost.

---

## 2. Sentry Concepts Applied Here

- **DSN**: project ingest address; read only from `SENTRY_DSN` env, never hardcoded. Both `SENTRY_ENABLED=true` and a non-empty DSN are required.
- **Environment**: `SENTRY_ENVIRONMENT` (defaults to `NODE_ENV`) separates development/staging/production issue streams.
- **Release**: `SENTRY_RELEASE` (can be injected at Docker build time via `ARG SENTRY_RELEASE`) ties issues to a deployed version and enables regression detection and source-map association.
- **Issues & grouping**: identical unhandled exceptions/fingerprints collapse into one issue. Manual captures attach tags (`component`, `example`) and extra context without leaking secrets.
- **Breadcrumbs**: recent events leading up to an error; scrubbed with the same sensitive-data rules as events.
- **Check-ins**: `@SentryCron` wraps a scheduled job so Sentry records `in_progress` → `ok`/`error`; a missing check-in is detected server-side from the monitor schedule, `checkinMargin`, and `maxRuntime`.
- **Privacy / data collection**: strict `dataCollection` flags plus `beforeSend`, `beforeSendSpan`, `beforeBreadcrumb` sanitizers strip headers, cookies, bodies, query strings, DB parameters, local variables, and source context lines.

---

## 3. Implementation

### Early initialization (`src/monitoring/instrument.ts`)

`src/main.ts` imports `./monitoring/instrument` as its first line, before `reflect-metadata` and Nest bootstrap. `instrument.ts` loads `.env` and `.env.${NODE_ENV}` without overriding inherited environment variables, reads config with `readSentryEnvironment()`, and calls `Sentry.init(buildSentryInitOptions())` only when enabled and `!Sentry.getClient()`. This guarantees a single initialization before any instrumented module loads.

### Validation (`src/config/validation.schema.ts`, `src/config/configuration.ts`)

| Variable | Default | Purpose |
|---|---|---|
| `SENTRY_ENABLED` | `false` | Master switch; requires `SENTRY_DSN` |
| `SENTRY_DSN` | empty | Ingest DSN (http/https URI or empty) |
| `SENTRY_ENVIRONMENT` | `NODE_ENV` | Non-empty, no whitespace or `/`, cannot be `None` |
| `SENTRY_RELEASE` | empty | Release identifier |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.1` | `0..1` |
| `SENTRY_PROFILES_SAMPLE_RATE` | `0` | `0..1`; `0` disables profiling |
| `SENTRY_PROFILE_LIFECYCLE` | `trace` | `trace` or `manual` (current v11 option) |
| `SENTRY_DEBUG` | `false` | SDK debug logs |
| `MONITORING_EXAMPLES_ENABLED` | `true` (non-production) | Guards dev-only example endpoints |

`readSentryEnvironment()` is defensive too: invalid sample rates fall back to defaults and `enabled` is false unless both the flag and DSN are present. The app boots normally with no DSN.

### Automatic instrumentation (`src/monitoring/sentry.config.ts`)

- `nestIntegration({ monitorCronJobs: false })`: Sentry tracing interceptor is enabled; cron check-in instrumentation is handled explicitly by `@SentryCron` to avoid duplicate check-ins.
- `postgresIntegration({ ignoreConnectSpans: true })`: OpenTelemetry `@opentelemetry/instrumentation-pg` records PostgreSQL query spans for `pg >= 8 < 9` (this project uses `pg ^8`), attaching them to the active trace. Connection spans are ignored to reduce noise.
- `nodeProfilingIntegration()` is added only when `profileSessionSampleRate > 0`; sample rate maps to `profileSessionSampleRate` + `profileLifecycle` (not deprecated `profilesSampleRate`).
- HTTP/Express instrumentation is part of `@sentry/node` defaults; `SentryModule.forRoot()` registers `SentryTracingInterceptor` for Nest handlers.

### Manual instrumentation (`src/monitoring/monitoring.service.ts`)

`MonitoringService` is the safe API for application code:

- `captureException(error, { tags, extra, mechanism })`
- `captureMessage(message, level, { tags, extra })`
- `addBreadcrumb(...)`
- `setSafeUserContext(id)` — only opaque IDs matching `^[A-Za-z0-9_.:-]{1,128}$`; emails/IP addresses/empty values clear user context
- `traceOperation({ name, op, attributes }, callback)` — wraps `Sentry.startSpan`
- `runMonitoredJob(slug, monitorConfig, callback)` — wraps `Sentry.withMonitor` when enabled

All methods are no-ops when monitoring is disabled (except `traceOperation`, which still runs the callback so business logic never depends on Sentry).

```ts
const result = await this.monitoringService.traceOperation(
  { name: 'backup.run', op: 'backup', attributes: { 'backup.mode': 'scheduled' } },
  () => this.backupService.create(),
);
```

### Error filters and duplicate avoidance

`MonitoringModule.forRoot()` registers two global `APP_FILTER`s:

```ts
providers: [
  { provide: APP_FILTER, useClass: SentryGlobalFilter },
  { provide: APP_FILTER, useClass: HttpExceptionMonitoringFilter },
]
```

Nest calls `filters.reverse()` in `RouterExceptionFilters.create()`, so the **last** registered global filter is evaluated first. `HttpExceptionMonitoringFilter` (`@Catch(HttpException)`) therefore runs before `SentryGlobalFilter` (`@Catch()`):

- 4xx `HttpException` → neither filter reports an error (expected client error).
- 5xx `HttpException` → `HttpExceptionMonitoringFilter` captures once with `http.status_code`, `http.method`, `http.route` tags and `mechanism: { handled: true, type: 'nestjs.http_exception' }`, then delegates to `BaseExceptionFilter` for the HTTP response. `SentryGlobalFilter` sees expected `HttpException` via `isExpectedError` and does not report a duplicate.
- Unexpected `Error` → `SentryGlobalFilter` captures once with `mechanism: { handled: false, type: 'auto.http.nestjs.global_filter' }`.

### Cron check-ins (`src/monitoring/monitored-job.service.ts`)

`MonitoredJobService` is an independent, self-contained `@Cron('*/5 * * * *', { name: 'monitoring-heartbeat', timeZone: 'UTC' })` job. `@SentryCron('monitoring-heartbeat', { schedule: { type: 'crontab', value: '*/5 * * * *' }, checkinMargin: 2, maxRuntime: 3, timezone: 'UTC', failureIssueThreshold: 1, recoveryThreshold: 1 })` registers the monitor with Sentry. Successful runs send `ok`; failures send `error` via `Sentry.withMonitor`. `runManualCheckIn('ok' | 'error')` demonstrates the same lifecycle on demand. `@nestjs/schedule` `ScheduleModule.forRoot()` already exists in `BackupModule`, so no new scheduler dependency was added.

### Privacy (`src/monitoring/privacy.ts`)

Every outbound event, span, and breadcrumb is passed through `scrubSensitiveData` / `sanitizeEvent` / `sanitizeSpan` / `sanitizeBreadcrumb`:

- Keys matching password/token/secret/authorization/cookie/session/API-key patterns become `[Filtered]`.
- `Bearer ...`, `Basic ...`, JWTs, `postgres://user:pass@host` strings, and URL query strings are redacted.
- Request headers, cookies, bodies, query strings, response bodies, stack-frame local variables, and source context lines are removed.
- SQL statement text (`db.query.text`) is **preserved** so performance bottlenecks remain diagnosable, while bound parameters are disabled via `dataCollection.databaseQueryData: false`.

### Dev-only examples (`src/monitoring/examples/monitoring-examples.controller.ts`)

All routes are under `/monitoring-examples` and guarded by `MonitoringExamplesGuard`, which throws `NotFoundException` unless `monitoring.examplesEnabled` is true (non-production and `MONITORING_EXAMPLES_ENABLED !== 'false'`). Docker Compose sets `MONITORING_EXAMPLES_ENABLED: "false"`.

| Route | Demonstrates |
|---|---|
| `GET /monitoring-examples/test-error` | Unhandled error → automatic `SentryGlobalFilter` capture |
| `GET /monitoring-examples/http-500` | 500 `HttpException` → `HttpExceptionMonitoringFilter` capture without duplicates |
| `GET /monitoring-examples/manual-capture` | `captureException` + `captureMessage` + tags/extra/breadcrumb, with a secret that must be `[Filtered]` |
| `GET /monitoring-examples/slow-operation?delayMs=500` | Nested `Sentry.startSpan` (clamped 50–3000 ms) |
| `GET /monitoring-examples/db-trace` | Real PostgreSQL query span via `DataSource.query('SELECT version() AS version')` |
| `GET /monitoring-examples/cron-checkin?outcome=ok\|error` | `Sentry.withMonitor` check-in lifecycle |
| `GET /monitoring-examples/active-trace` | Active trace/span identifiers and safe user context |

---

## 4. Production

1. Provide `SENTRY_DSN` as a secret in the environment (never in the image or repository). Set `SENTRY_ENABLED=true`, `SENTRY_ENVIRONMENT=production`, and `SENTRY_RELEASE=<version>`.
2. Start with `SENTRY_TRACES_SAMPLE_RATE=0.05`–`0.2` and `SENTRY_PROFILES_SAMPLE_RATE=0` (opt into profiling after tracing volume is understood); use `SENTRY_PROFILE_LIFECYCLE=trace` unless manual profiling is deliberately needed.
3. Keep `MONITORING_EXAMPLES_ENABLED=false` in every shared/deployed environment.
4. Upload source maps with Sentry CLI in CI using a separate auth token (docs: https://docs.sentry.io/platforms/javascript/guides/nestjs/sourcemaps/); no CLI config is stored in the repo.
5. Create Sentry alerts for 5xx spikes, new/regressed issues, slow PostgreSQL transactions, and missed `monitoring-heartbeat` check-ins.
6. Review `src/monitoring/privacy.ts` whenever new payload fields are added; never loosen `dataCollection` flags without a privacy review.
7. Run `npm run lint`, `npm test`, `npm run build`, and `npm run test:e2e` (with PostgreSQL available) before deploying.

### Docker

`docker-compose.yml` passes `SENTRY_*` env vars to `api` with examples disabled. `Dockerfile` accepts `ARG SENTRY_RELEASE=unknown` / `ENV SENTRY_RELEASE=${SENTRY_RELEASE}` so releases can be stamped at build time:

```bash
docker compose build --build-arg SENTRY_RELEASE=database-backup@1.2.3 api
```

### Local development

Default `.env.development` has `SENTRY_ENABLED=false` and empty `SENTRY_DSN`, so Sentry is inert and startup never fails without credentials. Set `SENTRY_ENABLED=true`, `SENTRY_DSN=...`, `SENTRY_TRACES_SAMPLE_RATE=1`, and `MONITORING_EXAMPLES_ENABLED=true` locally to explore example endpoints.

### Troubleshooting

| Symptom | Cause / Fix |
|---|---|
| No events in Sentry | `SENTRY_ENABLED` must be `true` and `SENTRY_DSN` non-empty; check `SENTRY_DEBUG=true` |
| `Cannot find package '@sentry/profiling-node'` | Native profiler optional dependency missing; `npm install` and rebuild native modules |
| Jest warning about diagnostics-channel injection hooks | Expected under Jest; tests pass `enableRuntimeChannelInjection: false` in `Sentry.init` |
| Duplicate errors | Check `APP_FILTER` order: `SentryGlobalFilter` must be registered before `HttpExceptionMonitoringFilter` so `filters.reverse()` evaluates the custom filter first |
| Missing query spans | Requires `pg >= 8 < 9` and `tracesSampleRate > 0`; Docker/Jest runtime OTel hooks may be limited |
| Sensitive value in an event | Add field/pattern to `src/monitoring/privacy.ts` and cover with a unit test |

---

## 5. Learning Objectives

After studying this subsystem you should be able to:

1. Explain the difference between error monitoring, performance monitoring, distributed tracing, structured logging, and cron check-ins.
2. Describe trace, span, parent/child relationship, context propagation, and sampling, and implement nested custom spans with `Sentry.startSpan`.
3. Identify what `@sentry/nestjs` auto-instruments (HTTP, Nest interceptors, PostgreSQL via `pg`/OpenTelemetry) and what requires explicit code (manual captures, cron check-ins).
4. Initialize the SDK before Nest bootstrap exactly once and keep startup safe when disabled.
5. Prevent duplicate error reporting by controlling global filter order and understanding `isExpectedError`.
6. Design privacy-first telemetry with strict `dataCollection` flags and recursive sanitizers that preserve debug value while blocking secrets and PII.
7. Wire ConfigModule/Joi validation for Sentry environment variables without breaking existing DB/backup config.
8. Verify behavior with unit and integration tests using a mock Sentry transport, without sending real events.

## Commands

```bash
npm test                  # unit + monitoring integration tests (mock transport)
npm run test:e2e          # existing backup e2e suite (requires PostgreSQL)
npm run build
npm run lint
```
