import winston from 'winston';
import { v4 as uuidv4 } from 'uuid';

const { combine, timestamp, printf, colorize, errors } = winston.format;

const structuredFormat = printf(({ level, message, timestamp: ts, correlationId, ...meta }) => {
  const metaStr = Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
  const corrId = correlationId ? ` [${correlationId as string}]` : '';
  return `${ts as string} ${level}${corrId}: ${message as string}${metaStr}`;
});

export function createLogger(level: string = 'info'): winston.Logger {
  return winston.createLogger({
    level,
    format: combine(errors({ stack: true }), timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' })),
    defaultMeta: {},
    transports: [
      new winston.transports.Console({
        format: combine(colorize(), structuredFormat),
      }),
      new winston.transports.File({
        filename: 'logs/error.log',
        level: 'error',
        format: combine(timestamp(), winston.format.json()),
        maxsize: 10 * 1024 * 1024,
        maxFiles: 5,
      }),
      new winston.transports.File({
        filename: 'logs/combined.log',
        format: combine(timestamp(), winston.format.json()),
        maxsize: 10 * 1024 * 1024,
        maxFiles: 5,
      }),
    ],
  });
}

export function generateCorrelationId(): string {
  return uuidv4();
}

export function withCorrelation(
  logger: winston.Logger,
  correlationId: string,
): winston.Logger {
  return logger.child({ correlationId });
}

const defaultLogger = createLogger(process.env.LOG_LEVEL ?? 'info');

export default defaultLogger;
