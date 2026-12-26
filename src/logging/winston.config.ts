import {
  utilities as nestWinstonFormat,
  WinstonModuleOptions,
} from "nest-winston";
import * as winston from "winston";
import * as path from "path";

const isProduction = process.env.NODE_ENV === "production";
const logLevel = process.env.LOG_LEVEL ?? (isProduction ? "info" : "debug");
const logsDir = path.resolve(process.cwd(), "logs");

const jsonFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json(),
);

const consoleFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  nestWinstonFormat.format.nestLike("BackupSystem", {
    colors: !isProduction,
    prettyPrint: !isProduction,
  }),
);

export const winstonConfig: WinstonModuleOptions = {
  level: logLevel,
  defaultMeta: { service: "database-backup" },
  transports: [
    new winston.transports.Console({
      format: isProduction ? jsonFormat : consoleFormat,
    }),
    new winston.transports.File({
      dirname: logsDir,
      filename: "backup-error.log",
      level: "error",
      format: jsonFormat,
      maxsize: 5 * 1024 * 1024,
      maxFiles: 5,
    }),
    new winston.transports.File({
      dirname: logsDir,
      filename: "backup-combined.log",
      format: jsonFormat,
      maxsize: 10 * 1024 * 1024,
      maxFiles: 10,
    }),
  ],
};
