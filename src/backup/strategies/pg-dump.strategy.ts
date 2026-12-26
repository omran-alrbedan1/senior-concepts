import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import { Configuration } from "../../config/configuration";
import { BackupExecutionResult } from "../interfaces/backup.interface";

export interface PgDumpOptions {
  outputPath: string;
}

@Injectable()
export class PgDumpStrategy {
  constructor(
    private readonly configService: ConfigService<Configuration, true>,
  ) {}

  async run(options: PgDumpOptions): Promise<BackupExecutionResult> {
    const db = this.configService.get("database", { infer: true });
    const backup = this.configService.get("backup", { infer: true });
    const executable = backup.pgDumpPath || "pg_dump";
    const startedAt = new Date();

    const args = [
      "-h",
      db.host,
      "-p",
      String(db.port),
      "-U",
      db.username,
      "-Fc",
      "-Z",
      "6",
      "-f",
      options.outputPath,
      db.database,
    ];

    await this.spawnProcess(executable, args, {
      PGPASSWORD: db.password,
      PGSSLMODE: db.ssl ? "require" : "prefer",
    });

    const stat = await fs.stat(options.outputPath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error("Backup file was not created or is empty");
    }

    const completedAt = new Date();
    return {
      filename: options.outputPath.split(/[/\\]/).pop() as string,
      filePath: options.outputPath,
      fileSize: stat.size,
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
        reject(new Error(`pg_dump process error: ${err.message}`)),
      );
      child.on("close", (code) => {
        if (code === 0) return resolve();
        reject(
          new Error(
            `pg_dump exited with code ${code}${stderr ? `: ${this.sanitize(stderr)}` : ""}`,
          ),
        );
      });
    });
  }

  private sanitize(message: string): string {
    return message.replace(/password[^\s]*/gi, "password=***").trim();
  }
}
