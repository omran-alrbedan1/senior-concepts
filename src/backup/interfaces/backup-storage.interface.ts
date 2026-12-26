export interface BackupStorage {
  ensureBaseDirectory(): Promise<void>;
  resolveSafePath(filename: string): string;
  generateFilename(timestamp?: Date): string;
  exists(filename: string): Promise<boolean>;
  stat(filename: string): Promise<{ size: number; mtime: Date }>;
  listBackupFiles(): Promise<string[]>;
  delete(filename: string): Promise<void>;
  createReadStream(filename: string): import("fs").ReadStream;
}
