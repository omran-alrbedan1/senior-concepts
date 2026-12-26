import { ConfigService } from "@nestjs/config";
import { Configuration } from "../../config/configuration";
import { EventEmitter } from "events";
import * as childProcess from "child_process";
import { PgDumpStrategy } from "./pg-dump.strategy";
import { PgRestoreStrategy } from "./pg-restore.strategy";

jest.mock("child_process", () => ({
  spawn: jest.fn(),
}));

const spawnMock = childProcess.spawn as jest.Mock;

function fakeProcess(
  exitCode: number | null,
  error?: Error,
  stderr = "",
): EventEmitter {
  const proc = new EventEmitter() as EventEmitter & { stderr: EventEmitter };
  proc.stderr = new EventEmitter();
  setImmediate(() => {
    if (error) {
      proc.emit("error", error);
      return;
    }
    if (stderr) proc.stderr.emit("data", Buffer.from(stderr));
    proc.emit("close", exitCode);
  });
  return proc;
}

const config = {
  get: (key: string) => {
    if (key === "database") {
      return {
        host: "localhost",
        port: 5436,
        username: "postgres",
        password: "super-secret-password",
        database: "test_db",
        ssl: false,
      };
    }
    if (key === "backup") {
      return { pgDumpPath: "pg_dump", pgRestorePath: "pg_restore" };
    }
    return undefined;
  },
} as unknown as ConfigService<Configuration, true>;

describe("PgDumpStrategy", () => {
  let strategy: PgDumpStrategy;

  beforeEach(() => {
    jest.clearAllMocks();
    strategy = new PgDumpStrategy(config);
  });

  it("spawns pg_dump with custom format and passes password via env only", async () => {
    const fs = await import("fs");
    const statSpy = jest
      .spyOn(fs.promises, "stat")
      .mockResolvedValue({ isFile: () => true, size: 2048 } as never);
    spawnMock.mockImplementation(() => fakeProcess(0));

    const result = await strategy.run({ outputPath: "/tmp/backup.dump" });

    expect(result.fileSize).toBe(2048);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    const [cmd, args, options] = spawnMock.mock.calls[0];
    expect(cmd).toBe("pg_dump");
    expect(args).toContain("-Fc");
    expect(args).toContain("test_db");
    expect(args).not.toContain("super-secret-password");
    expect(options.env.PGPASSWORD).toBe("super-secret-password");
    statSpy.mockRestore();
  });

  it("rejects non-zero exit codes and sanitizes stderr", async () => {
    spawnMock.mockImplementation(() =>
      fakeProcess(1, undefined, "password=super-secret-password failed"),
    );

    await expect(
      strategy.run({ outputPath: "/tmp/backup.dump" }),
    ).rejects.toThrow(/pg_dump exited with code 1/);
    try {
      await strategy.run({ outputPath: "/tmp/backup.dump" });
    } catch (error) {
      expect((error as Error).message).not.toContain("super-secret-password");
    }
  });

  it("rejects process spawn errors", async () => {
    spawnMock.mockImplementation(() => fakeProcess(null, new Error("ENOENT")));
    await expect(
      strategy.run({ outputPath: "/tmp/backup.dump" }),
    ).rejects.toThrow(/pg_dump process error/);
  });

  it("rejects empty or missing backup files", async () => {
    const fs = await import("fs");
    spawnMock.mockImplementation(() => fakeProcess(0));
    const statSpy = jest
      .spyOn(fs.promises, "stat")
      .mockResolvedValue({ isFile: () => true, size: 0 } as never);
    await expect(
      strategy.run({ outputPath: "/tmp/backup.dump" }),
    ).rejects.toThrow(/empty/);

    statSpy.mockRejectedValue(new Error("ENOENT"));
    await expect(
      strategy.run({ outputPath: "/tmp/backup.dump" }),
    ).rejects.toThrow(/ENOENT/);
    statSpy.mockRestore();
  });
});

describe("PgRestoreStrategy", () => {
  let strategy: PgRestoreStrategy;

  beforeEach(() => {
    jest.clearAllMocks();
    strategy = new PgRestoreStrategy(config);
  });

  it("spawns pg_restore against the target database", async () => {
    spawnMock.mockImplementation(() => fakeProcess(0));
    const result = await strategy.run({
      backupFilePath: "/tmp/backup.dump",
      backupFilename: "backup.dump",
      targetDatabase: "restore_target",
      clean: true,
    });

    expect(result.targetDatabase).toBe("restore_target");
    const [cmd, args, options] = spawnMock.mock.calls[0];
    expect(cmd).toBe("pg_restore");
    expect(args).toContain("restore_target");
    expect(args).toContain("--clean");
    expect(options.env.PGPASSWORD).toBe("super-secret-password");
  });

  it("rejects non-zero restore exit codes", async () => {
    spawnMock.mockImplementation(() =>
      fakeProcess(1, undefined, "restore error"),
    );
    await expect(
      strategy.run({
        backupFilePath: "/tmp/backup.dump",
        backupFilename: "backup.dump",
        targetDatabase: "restore_target",
      }),
    ).rejects.toThrow(/pg_restore exited with code 1/);
  });
});
