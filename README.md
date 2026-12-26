# PostgreSQL Database Backup System

An independent NestJS learning concept implementing automated PostgreSQL backups, restore, retention, scheduling, concurrency protection, backup history, and Winston structured logging.

Full documentation: [`src/backup/README.md`](./src/backup/README.md).

## Quick Start

```bash
cp .env.example .env.development
docker compose --env-file .env.development up -d
npm install
npm run migration:run
npm run start:dev           # http://localhost:3100
```

## Commands

| Command | Purpose |
|---|---|
| `npm run migration:run` | Create `backup_history` table |
| `npm test` | Unit tests |
| `npm run test:e2e` | Integration tests against an isolated PostgreSQL database |
| `npm run build` / `npm run lint` | Compile / lint |

All endpoints require the `x-backup-token` header (`BACKUP_ADMIN_TOKEN`); see `src/backup/README.md` for API, restore, security, and production guidance.
