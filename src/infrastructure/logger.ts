import "server-only";

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogContext {
  requestId?: string;
  actorId?: number;
  orderId?: number | string;
  command?: string;
  duration?: number;
  [key: string]: unknown;
}

const sensitiveKey = /(authorization|cookie|password|secret|token|authkey|p256dh|endpoint)/i;

function sanitizeLogValue(value: unknown, key = "", depth = 0): unknown {
  if (sensitiveKey.test(key)) return "[REDACTED]";
  if (depth >= 3) return "[TRUNCATED]";
  if (value instanceof Error) return { name: value.name };
  if (Array.isArray(value)) return value.map((item) => sanitizeLogValue(item, key, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        sanitizeLogValue(childValue, childKey, depth + 1),
      ]),
    );
  }
  return value;
}

function sanitizeContext(context?: LogContext): LogContext | undefined {
  return context ? sanitizeLogValue(context) as LogContext : undefined;
}

function createLogEntry(level: LogLevel, message: string, context?: LogContext) {
  return {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...sanitizeContext(context),
  };
}

export const logger = {
  info: (message: string, context?: LogContext) => {
    console.log(JSON.stringify(createLogEntry('info', message, context)));
  },
  warn: (message: string, context?: LogContext) => {
    console.warn(JSON.stringify(createLogEntry('warn', message, context)));
  },
  error: (message: string, context?: LogContext) => {
    console.error(JSON.stringify(createLogEntry('error', message, context)));
  },
  debug: (message: string, context?: LogContext) => {
    if (process.env.NODE_ENV === 'development') {
      console.debug(JSON.stringify(createLogEntry('debug', message, context)));
    }
  },
};
