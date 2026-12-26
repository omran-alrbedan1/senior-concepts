import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from "typeorm";
import { BackupStatus } from "../enums/backup-status.enum";

@Entity("backup_history")
export class BackupHistory {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", length: 255 })
  filename: string;

  @Column({ name: "database_name", type: "varchar", length: 128 })
  databaseName: string;

  @Column({ type: "varchar", length: 16 })
  status: BackupStatus;

  @Column({ name: "started_at", type: "timestamptz" })
  startedAt: Date;

  @Column({ name: "completed_at", type: "timestamptz", nullable: true })
  completedAt: Date | null;

  @Column({ type: "integer", nullable: true })
  duration: number | null;

  @Column({ name: "file_size", type: "bigint", nullable: true })
  fileSize: string | null;

  @Column({ name: "error_message", type: "text", nullable: true })
  errorMessage: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt: Date;
}
