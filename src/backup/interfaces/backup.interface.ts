import { BackupStatus } from "../enums/backup-status.enum";

export interface BackupRecord {
  id: string;
  filename: string;
  databaseName: string;
  status: BackupStatus;
  startedAt: Date;
  completedAt: Date | null;
  duration: number | null;
  fileSize: number | null;
  errorMessage: string | null;
  createdAt: Date;
}

export interface BackupExecutionResult {
  filename: string;
  filePath: string;
  fileSize: number;
  startedAt: Date;
  completedAt: Date;
  durationMs: number;
}

export interface RestoreExecutionResult {
  backupFilename: string;
  targetDatabase: string;
  startedAt: Date;
  completedAt: Date;
  durationMs: number;
}
