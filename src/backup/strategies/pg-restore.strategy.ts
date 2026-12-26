import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { spawn } from "child_process";
import { Configuration } from "../../config/configuration";
import { RestoreExecutionResult } from "../interfaces/backup.interface";

export interface PgRestoreOptions {
  backupFilePath: string;
  backupFilename: string;
  targetDatabase: string;
  clean?: boolean;
}

@Injectable()
export class PgRestoreStrategy {
  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {}

  async run(options: PgRestoreOptions): Promise<RestoreExecutionResult> {
    const db = this.configService.get("database", { infer: true });
    const backup = this.configService.get("backup", { infer: true });
    const executable = backup.pgRestorePath || "pg_restore";
    const startedAt = new Date();

    const args = [
      "-h",
      db.host,
      "-p",
      String(db.port),
      "-U",
      db.username,
      "-d",
      options.targetDatabase,
      "--no-owner",
      "--no-privileges",
      "-v",
    ];
    if (options.clean) {
      args.push("--clean", "--if-exists");
    }
    args.push(options.backupFilePath);

    await this.spawnProcess(executable, args, {
      PGPASSWORD: db.password,
      PGSSLMODE: db.ssl ? "require" : "prefer",
    });

    const completedAt = new Date();
    return {
      backupFilename: options.backupFilename,
      targetDatabase: options.targetDatabase,
      startedAt,
      completedAt,
      durationMs: completedAt.getTime() - startedAt.getTime(),
    };
  }

  private spawnProcess(
    executable: string,
    args: string[],
    envExtras: Record<string, string>,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, {
        env: { ...process.env, ...envExtras },
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
      });

      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
        if (stderr.length > 8000) stderr = stderr.slice(-8000);
      });

      child.on("error", (err) =>
        reject(new Error(`pg_restore process error: ${err.message}`)),
      );
      child.on("close", (code) => {
        // pg_restore may exit with 1 for warnings; treat as failure but include output
        if (code === 0) return resolve();
        reject(
          new Error(
            `pg_restore exited with code ${code}${stderr ? `: ${this.sanitize(stderr)}` : ""}`,
          ),
        );
      });
    });
  }

  private sanitize(message: string): string {
    return message.replace(/password[^\s]*/gi, "password=***").trim();
  }
}
