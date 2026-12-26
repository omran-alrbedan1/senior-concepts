import { spawnSync } from "child_process";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";
import { Client } from "pg";
import configuration from "../src/config/configuration";

const { database, backup } = configuration();
const DUMP_EXEC = backup.pgDumpPath || "pg_dump";
const RESTORE_EXEC = backup.pgRestorePath || "pg_restore";

function hasTool(executable: string): boolean {
  const result = spawnSync(executable, ["--version"], {
    windowsHide: true,
    stdio: "ignore",
  });
  return result.status === 0;
}

async function canConnect(): Promise<boolean> {
  const client = new Client({
    host: database.host,
    port: database.port,
    user: database.username,
    password: database.password,
    database: database.database,
    connectionTimeoutMillis: 2000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function run(
  executable: string,
  args: string[],
  env: Record<string, string>,
): void {
  const result = spawnSync(executable, args, {
    env: { ...process.env, ...env },
    windowsHide: true,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`${executable} failed: ${result.stderr}`);
  }
}

describe("Backup integration (isolated PostgreSQL)", () => {
  const targetDb = `backup_restore_test_${process.pid}`;
  const tempDir = path.join(os.tmpdir(), `backup-it-${process.pid}`);
  const dumpFile = path.join(tempDir, "backup-it.dump");
  const env = {
    PGPASSWORD: database.password,
    PGSSLMODE: database.ssl ? "require" : "prefer",
  };
  let available = false;

  beforeAll(async () => {
    available =
      hasTool(DUMP_EXEC) && hasTool(RESTORE_EXEC) && (await canConnect());
    if (!available) {
      console.warn(
        "Skipping backup integration tests: requires PostgreSQL on",
        `${database.host}:${database.port}`,
        "and pg_dump/pg_restore in PATH",
      );
      return;
    }
    await fs.mkdir(tempDir, { recursive: true });
  }, 30000);

  afterAll(async () => {
    if (!available) return;
    const admin = new Client({
      host: database.host,
      port: database.port,
      user: database.username,
      password: database.password,
      database: "postgres",
    });
    await admin.connect();
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [targetDb],
    );
    await admin.query(`DROP DATABASE IF EXISTS "${targetDb}"`);
    await admin.end();
    await fs.rm(tempDir, { recursive: true, force: true });
  }, 30000);

  it("creates a custom-format dump, restores into an isolated database, and verifies data", async () => {
    if (!available) return;

    const source = new Client({
      host: database.host,
      port: database.port,
      user: database.username,
      password: database.password,
      database: database.database,
    });
    await source.connect();
    await source.query(`
      CREATE TABLE IF NOT EXISTS backup_it_items (
        id serial PRIMARY KEY,
        label varchar(80) NOT NULL
      )
    `);
    await source.query(`TRUNCATE TABLE backup_it_items`);
    await source.query(
      `INSERT INTO backup_it_items (label) VALUES ('alpha'), ('beta')`,
    );
    await source.end();

    run(
      DUMP_EXEC,
      [
        "-h",
        database.host,
        "-p",
        String(database.port),
        "-U",
        database.username,
        "-Fc",
        "-f",
        dumpFile,
        database.database,
      ],
      env,
    );

    const stat = await fs.stat(dumpFile);
    expect(stat.isFile()).toBe(true);
    expect(stat.size).toBeGreaterThan(0);

    const admin = new Client({
      host: database.host,
      port: database.port,
      user: database.username,
      password: database.password,
      database: "postgres",
    });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${targetDb}"`);
    await admin.end();

    run(
      RESTORE_EXEC,
      [
        "-h",
        database.host,
        "-p",
        String(database.port),
        "-U",
        database.username,
        "-d",
        targetDb,
        "--no-owner",
        "--no-privileges",
        dumpFile,
      ],
      env,
    );

    const target = new Client({
      host: database.host,
      port: database.port,
      user: database.username,
      password: database.password,
      database: targetDb,
    });
    await target.connect();
    const tables = await target.query(
      `SELECT to_regclass('public.backup_it_items') AS tbl`,
    );
    expect(tables.rows[0].tbl).toBe("backup_it_items");
    const rows = await target.query(
      `SELECT label FROM backup_it_items ORDER BY label`,
    );
    expect(rows.rows.map((r) => r.label)).toEqual(["alpha", "beta"]);
    await target.end();
  }, 120000);
});
