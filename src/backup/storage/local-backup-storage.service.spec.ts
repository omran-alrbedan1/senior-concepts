import { ConfigService } from "@nestjs/config";
import { Configuration } from "../../config/configuration";
import { LocalBackupStorageService } from "./local-backup-storage.service";

const config = {
  get: () => ({ directory: "./backups" }),
} as unknown as ConfigService<Configuration, true>;

describe("LocalBackupStorageService", () => {
  let service: LocalBackupStorageService;

  beforeEach(() => {
    service = new LocalBackupStorageService(config);
  });

  it("generates unique timestamp-based filenames matching the safe pattern", () => {
    const first = service.generateFilename(
      new Date("2026-12-24T02:00:00.123Z"),
    );
    const second = service.generateFilename(
      new Date("2026-12-24T02:00:00.124Z"),
    );

    expect(first).toBe("backup-20261224-020000-123.dump");
    expect(second).toBe("backup-20261224-020000-124.dump");
    expect(first).not.toBe(second);
    expect(service.isBackupFilename(first)).toBe(true);
  });

  it("rejects path traversal and arbitrary filenames", () => {
    expect(() => service.resolveSafePath("../../etc/passwd")).toThrow();
    expect(() =>
      service.resolveSafePath("backup-20261224-020000-123.dump/../../evil"),
    ).toThrow();
    expect(() => service.resolveSafePath("custom.dump")).toThrow();
    expect(() => service.resolveSafePath("")).toThrow();
  });

  it("resolves a valid filename inside the base directory", () => {
    const resolved = service.resolveSafePath("backup-20261224-020000-123.dump");
    expect(resolved).toContain("backups");
    expect(resolved.endsWith("backup-20261224-020000-123.dump")).toBe(true);
  });

  it("detects only recognized backup filenames", () => {
    expect(service.isBackupFilename("backup-20261224-020000-123.dump")).toBe(
      true,
    );
    expect(service.isBackupFilename("backup-error.log")).toBe(false);
    expect(
      service.isBackupFilename("backup-20261224-020000-123.dump.tmp"),
    ).toBe(false);
  });
});
