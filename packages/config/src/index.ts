import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { evmAddressSchema } from '@agen-007/shared';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const MIN_SECRET_LENGTH = 32;
const HOUR_MS = 3_600_000;

const loopbackHost = z
  .string()
  .default('127.0.0.1')
  .refine((h) => LOOPBACK_HOSTS.has(h), 'must be a loopback host (127.0.0.1, ::1 or localhost)');

const port = (fallback: number) => z.coerce.number().int().min(1).max(65535).default(fallback);

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

const optionalPositiveNumber = optionalString
  .transform((v) => (v === null ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v > 0), 'must be a positive number');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  API_HOST: loopbackHost,
  API_PORT: port(3001),
  WEB_HOST: loopbackHost,
  WEB_PORT: port(5173),
  WORKER_HEALTH_PORT: port(3002),
  DASHBOARD_PASSWORD_HASH: z
    .string()
    .regex(
      /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/,
      'generate it with: npm run auth:hash -- "password"',
    ),
  SESSION_SECRET: z
    .string()
    .min(MIN_SECRET_LENGTH, `must be at least ${MIN_SECRET_LENGTH} characters`),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  RPC_URL: optionalString,
  CHAIN_ID: optionalString,
  MONTRA_FACTORY_ADDRESS: optionalString,
  X_BEARER_TOKEN: optionalString,
  X_API_KEY: optionalString,
  X_API_SECRET: optionalString,
  X_API_BASE_URL: z.string().url().default('https://api.x.com/2'),
  X_PROVIDER_NAME: z
    .string()
    .regex(/^[a-z0-9-]{2,40}$/, 'lowercase letters, digits and dashes')
    .default('third-party'),
  X_PROVIDER_BASE_URL: optionalString.pipe(z.string().url().nullable()),
  X_PROVIDER_API_KEY: optionalString,
  ANTHROPIC_API_KEY: optionalString,
  ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
  ANTHROPIC_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  ANTHROPIC_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(64_000).default(8000),
  ANTHROPIC_DAILY_BUDGET_USD: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/, 'decimal USD, e.g. 2.50')
    .default('0'),
  ANTHROPIC_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(600_000).default(60_000),
  ANTHROPIC_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  ANTHROPIC_PRICE_INPUT_PER_MTOK: optionalPositiveNumber,
  ANTHROPIC_PRICE_OUTPUT_PER_MTOK: optionalPositiveNumber,
  AI_MIN_RULE_SCORE: z.coerce.number().int().min(0).max(100).default(35),
  TELEGRAM_BOT_TOKEN: optionalString,
  TELEGRAM_CHAT_ID: optionalString,
});

/** Parses a decimal USD string into integer micro-USD without floating point. */
export function usdToMicro(value: string): number {
  const [whole = '0', frac = ''] = value.split('.');
  return Number(whole) * 1_000_000 + Number(frac.padEnd(6, '0').slice(0, 6));
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  logLevel: string;
  api: { host: string; port: number };
  web: { host: string; port: number; origins: string[] };
  worker: { healthPort: number };
  auth: { passwordHash: string; sessionSecret: string; sessionTtlMs: number };
  databaseUrl: string;
  redisUrl: string;
  chain: { rpcUrl: string | null; chainId: number | null };
  montra: { factoryAddress: string | null };
  telegram: { botToken: string | null; chatId: string | null };
  ai: {
    /** True when an API key is present AND a daily budget is set. The key itself is not kept here. */
    enabled: boolean;
    apiKeyPresent: boolean;
    model: string;
    effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
    maxOutputTokens: number;
    dailyBudgetMicroUsd: number;
    timeoutMs: number;
    maxRetries: number;
    priceOverride: { inputPerMTok: number | null; outputPerMTok: number | null };
    minRuleScore: number;
  };
  x: {
    bearerToken: string | null;
    apiKey: string | null;
    apiSecret: string | null;
    apiBaseUrl: string;
    thirdParty: { name: string; baseUrl: string | null; apiKey: string | null };
  };
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

const configError = (lines: string[]) =>
  new ConfigError(`Invalid environment configuration:\n${lines.map((l) => `  - ${l}`).join('\n')}`);

export function loadConfig(env: NodeJS.ProcessEnv): Readonly<AppConfig> {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw configError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const e = parsed.data;

  const chainId = e.CHAIN_ID === null ? null : Number(e.CHAIN_ID);
  if (chainId !== null && (!Number.isInteger(chainId) || chainId <= 0)) {
    throw configError(['CHAIN_ID: must be a positive integer']);
  }
  if (e.MONTRA_FACTORY_ADDRESS && !evmAddressSchema.safeParse(e.MONTRA_FACTORY_ADDRESS).success) {
    throw configError(['MONTRA_FACTORY_ADDRESS: not a valid address']);
  }

  return Object.freeze({
    env: e.NODE_ENV,
    logLevel: e.LOG_LEVEL,
    api: { host: e.API_HOST, port: e.API_PORT },
    web: {
      host: e.WEB_HOST,
      port: e.WEB_PORT,
      origins: [`http://127.0.0.1:${e.WEB_PORT}`, `http://localhost:${e.WEB_PORT}`],
    },
    worker: { healthPort: e.WORKER_HEALTH_PORT },
    auth: {
      passwordHash: e.DASHBOARD_PASSWORD_HASH,
      sessionSecret: e.SESSION_SECRET,
      sessionTtlMs: e.SESSION_TTL_HOURS * HOUR_MS,
    },
    databaseUrl: e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    chain: { rpcUrl: e.RPC_URL, chainId },
    montra: { factoryAddress: e.MONTRA_FACTORY_ADDRESS },
    telegram: { botToken: e.TELEGRAM_BOT_TOKEN, chatId: e.TELEGRAM_CHAT_ID },
    ai: {
      enabled: Boolean(e.ANTHROPIC_API_KEY) && usdToMicro(e.ANTHROPIC_DAILY_BUDGET_USD) > 0,
      apiKeyPresent: Boolean(e.ANTHROPIC_API_KEY),
      model: e.ANTHROPIC_MODEL,
      effort: e.ANTHROPIC_EFFORT,
      maxOutputTokens: e.ANTHROPIC_MAX_OUTPUT_TOKENS,
      dailyBudgetMicroUsd: usdToMicro(e.ANTHROPIC_DAILY_BUDGET_USD),
      timeoutMs: e.ANTHROPIC_TIMEOUT_MS,
      maxRetries: e.ANTHROPIC_MAX_RETRIES,
      priceOverride: {
        inputPerMTok: e.ANTHROPIC_PRICE_INPUT_PER_MTOK,
        outputPerMTok: e.ANTHROPIC_PRICE_OUTPUT_PER_MTOK,
      },
      minRuleScore: e.AI_MIN_RULE_SCORE,
    },
    x: {
      bearerToken: e.X_BEARER_TOKEN,
      apiKey: e.X_API_KEY,
      apiSecret: e.X_API_SECRET,
      apiBaseUrl: e.X_API_BASE_URL,
      thirdParty: {
        name: e.X_PROVIDER_NAME,
        baseUrl: e.X_PROVIDER_BASE_URL,
        apiKey: e.X_PROVIDER_API_KEY,
      },
    },
  });
}

/** Loads the nearest .env walking up from `startDir`. Variables already set win. */
export function loadDotEnv(startDir: string = process.cwd()): string | null {
  let dir = startDir;
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export const isLoopbackHost = (host: string): boolean => LOOPBACK_HOSTS.has(host);
