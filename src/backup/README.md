# PostgreSQL Database Backup System (Independent Concept)

A standalone, production-oriented backup and restore subsystem built with NestJS, TypeORM, PostgreSQL `pg_dump`/`pg_restore`, `@nestjs/schedule`, and Winston.

This branch (`database-backup`) is intentionally independent: it does **not** import or depend on multi-tenancy, cron-jobs, authentication, authorization, or database-indexing feature code. The only shared pieces are fundamental infrastructure (ConfigModule + Joi, TypeORM root connection, and the root Docker Compose file, extended with an `api` service and backup volumes).

---

## 1. What Is a Database Backup?

A database backup is a consistent copy of a database's schema and data stored separately from the live database so it can be used to recover from data loss, corruption, accidental deletes, failed migrations, or host failures.

## 2. Why Backups Matter

Backups are the last line of defense. Replication is not a backup: `DROP TABLE` or a bad `UPDATE` is replicated instantly to every replica. Migrations are not a backup either: they describe schema transitions, not point-in-time data. Backups let you roll back to a known-good state.

## 3. How `pg_dump` Works

`pg_dump` produces a consistent logical snapshot of a single PostgreSQL database using a repeatable-read transaction so concurrent writes do not corrupt the dump. It runs as an external process (`child_process.spawn`) with argument arrays — never a shell string — so there is no command injection surface. The password is passed through `PGPASSWORD` in the child process environment, never as a CLI argument (CLI arguments are visible in `ps`) and never in logs.

## 4. Why Custom Format (`-Fc`)

`-Fc` produces PostgreSQL's compressed custom archive. Benefits:

- Compressed by default (also `-Z 6` is set).
- Can be restored selectively with `pg_restore -l` / `-t`.
- Supports parallel restore (`-j`).
- `pg_restore` can reorder objects to satisfy dependencies.
- Safer than plain SQL when restoring into a different database name/roles (`--no-owner`, `--no-privileges`).

## 5. NestJS Scheduling

`BackupScheduler` uses `@nestjs/schedule`'s `SchedulerRegistry` with a `CronJob` so the expression and timezone are runtime-configurable. Registered in `onModuleInit`, disabled when `BACKUP_ENABLED=false`.

## 6. Cron Expressions

Standard 5-field expressions: `minute hour day-of-month month day-of-week`.

| Expression | Meaning |
|---|---|
| `0 2 * * *` | Daily at 02:00 in `BACKUP_TIMEZONE` |
| `0 2 * * 0` | Weekly on Sunday at 02:00 |
| `0 3 1 * *` | Monthly on the 1st at 03:00 |

`@nestjs/schedule` + `cron` supports 6-field expressions with seconds as the first field too (e.g. `0 0 2 * * *`). Always set `BACKUP_TIMEZONE` explicitly (default `UTC`) so DST transitions do not surprise you.

## 7. Winston Logging

`src/logging/winston.config.ts` defines a backup-specific Winston configuration integrated via `nest-winston` (`WinstonModule.forRoot`), and `main.ts` replaces the default Nest logger with `app.get(WINSTON_MODULE_NEST_PROVIDER)`.

- Development: readable `nestLike` console format + rotated JSON files.
- Production: JSON console format + rotated JSON files.
- Levels: `error`, `warn`, `info`, `debug` via `LOG_LEVEL`.
- Rotation: `maxsize` + `maxFiles` on file transports (`logs/backup-error.log`, `logs/backup-combined.log`).
- Structured events carry `event` names such as `backup.started`, `backup.completed`, `backup.failed`, `backup.lock_acquired`, `backup.lock_rejected`, `backup.cleanup_started`, `backup.deleted`, `backup.restore_started`, `backup.restore_completed`, `backup.restore_failed`.
- Passwords, tokens, and credentials are never logged. `pg_dump`/`pg_restore` stderr is sanitized before storage.

## 8. Structured Logging

Each log entry is a JSON object with `timestamp`, `level`, `service`, `message`, and contextual fields (`backupId`, `filename`, `durationMs`, `fileSize`, `targetDatabase`). This makes logs machine-searchable and safe to ship to a log aggregator.

## 9. Backup Storage

`BackupStorage` (`src/backup/interfaces/backup-storage.interface.ts`) abstracts storage operations. `LocalBackupStorageService` implements it on the local filesystem:

- Configurable `BACKUP_DIRECTORY`.
- Unique UTC timestamp filenames: `backup-YYYYMMDD-HHMMSS-mmm.dump` (milliseconds + unique constraint prevent overwrites).
- `resolveSafePath` enforces `path.basename` and a strict filename regex, blocking path traversal.
- Only recognized `backup-*.dump` files are listed or deleted; backup directories are never served statically.
- The interface makes adding an S3 provider later possible without changing `BackupService` or the strategies.

## 10. Retention Policy

After a successful backup, `cleanupOldBackups()` runs as a best-effort step (failures are logged, never failing the backup). It deletes only recognized backup files older than `BACKUP_RETENTION_DAYS`, preserving the latest successful backup and skipping files referenced by `PENDING`/`RUNNING` history entries.

## 11. Backup History

`BackupHistory` (`backup_history` table, created by migration `1700000000005-CreateBackupHistory`) records `id`, `filename`, `databaseName`, `status` (`PENDING`, `RUNNING`, `SUCCESS`, `FAILED`), `startedAt`, `completedAt`, `duration`, `fileSize`, `errorMessage`, and `createdAt`. Metadata is kept in PostgreSQL; file contents stay on disk. Error messages are sanitized/truncated and never include secrets.

## 12. Concurrency Protection

Two layers:

1. In-process `inFlight` boolean (reserved before the first `await` to avoid a race).
2. Cross-instance PostgreSQL advisory lock: `pg_try_advisory_lock(0x626b7570, 1)` on a dedicated `QueryRunner`. If another instance holds it, the run is rejected and logged as `backup.lock_rejected`. The lock is released in `finally` with `pg_advisory_unlock` and the connection is released; PostgreSQL automatically releases session locks if the process crashes.

No Redis/BullMQ is needed for this scope.

## 13. How to Restore a Backup

Restoration runs `pg_restore` against an **explicitly provided existing target database**, using `BACKUP_RESTORE_CONFIRM_TOKEN` as destructive-operation confirmation. Restoring into the configured primary database (`DB_NAME`) is explicitly refused.

```bash
# API (requires x-backup-token header with BACKUP_ADMIN_TOKEN)
POST /backups/:id/restore
{
  "targetDatabase": "restore_target",
  "confirm": "RESTORE_CHANGE_ME",
  "clean": false
}
```

Manual CLI equivalent:

```bash
pg_restore -h localhost -p 5436 -U postgres -Fc -d restore_target --no-owner --no-privileges backups/backup-20261224-020000-123.dump
```

## 14. How to Test a Restore

1. Create a separate database: `createdb -h localhost -p 5436 -U postgres restore_target`.
2. Trigger a backup via `POST /backups`, wait until `status=SUCCESS`.
3. Call `POST /backups/:id/restore` with `targetDatabase=restore_target` and the confirm token.
4. Connect to `restore_target` and verify tables/rows.
5. Never run integration tests against the development or production database; `test/backup.e2e-spec.ts` uses a dedicated temporary database (`backup_restore_test_<pid>`) which it drops in `afterAll`.

## 15. Docker Persistent Volumes

`docker-compose.yml` defines `backup_data:/app/backups` and `backup_logs:/app/logs` for the `api` service, so backups survive container recreation. `Dockerfile` installs `postgresql-client` (`pg_dump`, `pg_restore`) in the Node Alpine image.

## 16. Windows Development

Install PostgreSQL tools (e.g. PostgreSQL installer or `scoop install postgresql`) and point `BACKUP_PG_DUMP_PATH` / `BACKUP_PG_RESTORE_PATH` to the full `.exe` paths if they are not on `PATH`. Example:

```env
BACKUP_PG_DUMP_PATH=C:\Program Files\PostgreSQL\16\bin\pg_dump.exe
BACKUP_PG_RESTORE_PATH=C:\Program Files\PostgreSQL\16\bin\pg_restore.exe
BACKUP_DIRECTORY=./backups
```

## 17. Linux / Docker Production

Leave `BACKUP_PG_DUMP_PATH` and `BACKUP_PG_RESTORE_PATH` empty (or set to `/usr/bin/pg_dump` and `/usr/bin/pg_restore`). Set `BACKUP_DIRECTORY=/app/backups` (the mounted volume). Use `LOG_LEVEL=info`, JSON console logs, and strong `BACKUP_ADMIN_TOKEN` / `BACKUP_RESTORE_CONFIRM_TOKEN` secrets.

## 18. Common Errors

| Error | Cause / Fix |
|---|---|
| `ECONNREFUSED` | PostgreSQL not running or wrong `DB_HOST`/`DB_PORT`. |
| `pg_dump: not found` | PostgreSQL client tools missing; install or set `BACKUP_*_PATH`. |
| `password authentication failed` | Wrong `DB_PASSWORD`; verify env file loaded. |
| `pg_dump exited with code 1` | Inspect `errorMessage` in backup history (sanitized stderr); often permission or missing database. |
| `target database does not exist` | Create the target DB before calling restore. |
| `another backup is already running` | Advisory lock held by another instance; wait or check for stuck sessions. |

## 19. Security Best Practices

- The `BackupAdminGuard` is a simple shared static token (`x-backup-token`) — **not** real authentication. It is appropriate only for a learning concept or a protected internal network; replace it with real auth in production.
- Never expose `/backups` publicly or serve the backup directory statically.
- Downloaded dumps contain all data; encrypt storage at rest and use TLS in transit.
- Store backup files on a different host/object storage than the live database.
- Rotate the admin/restore tokens and never commit them.
- Test restores regularly; an untested backup is not a backup.

## 20. Production Recommendations

- Ship backups off-host (S3 with versioning + object lock / immutability).
- Apply 3-2-1 rule: 3 copies, 2 media, 1 offsite.
- Monitor `FAILED` history entries and backup age with alerts.
- Consider Point-in-Time Recovery (WAL archiving) for minimal RPO; not implemented here as it is a separate concept.
- Separate backup retention for daily, weekly, and monthly snapshots once volume warrants it.

## Backup vs Restore vs Migration vs Replication vs PITR

| Concept | Purpose |
|---|---|
| Backup | Full logical copy for recovery |
| Restore | Rebuilding a database from a backup |
| Migration | Versioned schema/data transformation |
| Replication | Continuous streaming copy for availability/read scaling (not a backup) |
| Point-in-Time Recovery | Replaying WAL to recover to an exact timestamp (future extension) |

## Commands

```bash
npm install
npm run migration:run     # creates backup_history table
npm run start:dev
npm test                  # unit tests
npm run test:e2e -- --testPathPatterns=backup.e2e-spec
npm run build
npm run lint
```
