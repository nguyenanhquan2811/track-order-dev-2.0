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

function createLogEntry(level: LogLevel, message: string, context?: LogContext) {
  return {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...context,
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
