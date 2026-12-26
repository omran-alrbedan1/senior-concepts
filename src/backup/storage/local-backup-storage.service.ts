import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { promises as fs } from "fs";
import { createReadStream, ReadStream } from "fs";
import * as path from "path";
import { Configuration } from "../../config/configuration";
import { BackupStorage } from "../interfaces/backup-storage.interface";

@Injectable()
export class LocalBackupStorageService implements BackupStorage {
  private readonly baseDir: string;

  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {
    const backup = this.configService.get("backup", { infer: true });
    this.baseDir = path.resolve(process.cwd(), backup.directory);
  }

  async ensureBaseDirectory(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
  }

  resolveSafePath(filename: string): string {
    this.assertSafeFilename(filename);
    const resolved = path.resolve(this.baseDir, filename);
    const relative = path.relative(this.baseDir, resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error("Invalid backup filename");
    }
    return resolved;
  }

  generateFilename(timestamp = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `backup-${timestamp.getUTCFullYear()}${pad(timestamp.getUTCMonth() + 1)}${pad(timestamp.getUTCDate())}-${pad(timestamp.getUTCHours())}${pad(timestamp.getUTCMinutes())}${pad(timestamp.getUTCSeconds())}-${timestamp.getUTCMilliseconds().toString().padStart(3, "0")}.dump`;
  }

  async exists(filename: string): Promise<boolean> {
    try {
      await fs.access(this.resolveSafePath(filename));
      return true;
    } catch {
      return false;
    }
  }

  async stat(filename: string): Promise<{ size: number; mtime: Date }> {
    const st = await fs.stat(this.resolveSafePath(filename));
    return { size: st.size, mtime: st.mtime };
  }

  async listBackupFiles(): Promise<string[]> {
    await this.ensureBaseDirectory();
    const entries = await fs.readdir(this.baseDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && this.isBackupFilename(e.name))
      .map((e) => e.name)
      .sort();
  }

  async delete(filename: string): Promise<void> {
    await fs.unlink(this.resolveSafePath(filename));
  }

  createReadStream(filename: string): ReadStream {
    return createReadStream(this.resolveSafePath(filename));
  }

  isBackupFilename(name: string): boolean {
    return /^backup-\d{8}-\d{6}-\d{3}\.dump$/.test(name);
  }

  private assertSafeFilename(filename: string): void {
    if (
      !filename ||
      filename !== path.basename(filename) ||
      !this.isBackupFilename(filename)
    ) {
      throw new Error("Invalid backup filename");
    }
  }
}
