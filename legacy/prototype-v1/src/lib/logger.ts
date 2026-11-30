export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  [key: string]: unknown;
}

function emit(level: LogLevel, scope: string, message: string, context?: LogContext): void {
  const consoleMethod =
    level === "error"
      ? console.error
      : level === "warn"
        ? console.warn
        : level === "debug"
          ? console.debug
          : console.info;
  consoleMethod(`[nswt:${scope}] ${message}`, context ?? {});
}

export const logger = {
  debug: (scope: string, message: string, context?: LogContext) =>
    emit("debug", scope, message, context),
  info: (scope: string, message: string, context?: LogContext) =>
    emit("info", scope, message, context),
  warn: (scope: string, message: string, context?: LogContext) =>
    emit("warn", scope, message, context),
  error: (scope: string, message: string, context?: LogContext) =>
    emit("error", scope, message, context),
};
