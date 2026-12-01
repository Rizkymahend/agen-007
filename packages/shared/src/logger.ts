import { pino, type Logger, type LoggerOptions } from 'pino';

export type { Logger };

/** Keys whose values must never reach log output. */
const REDACT_PATHS = [
  'password',
  '*.password',
  'passwordHash',
  'sessionSecret',
  'token',
  '*.token',
  'cookie',
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  'privateKey',
  '*.privateKey',
  'bearerToken',
];

export function createLogger(service: string, level = 'info', extra: LoggerOptions = {}): Logger {
  return pino({
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...extra,
  });
}
