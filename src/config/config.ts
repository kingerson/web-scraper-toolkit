import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const configSchema = z.object({
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
  logLevel: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),
  browser: z.object({
    headless: z.boolean().default(true),
    maxInstances: z.number().int().min(1).max(10).default(3),
  }),
  rateLimit: z.object({
    maxRequests: z.number().int().min(1).default(10),
    windowMs: z.number().int().min(1000).default(60_000),
  }),
  proxy: z.object({
    enabled: z.boolean().default(false),
    list: z.array(z.object({
      host: z.string(),
      port: z.number(),
    })).default([]),
  }),
  storage: z.object({
    type: z.enum(['json', 'csv']).default('json'),
    path: z.string().default('./output'),
  }),
});

export type AppConfig = z.infer<typeof configSchema>;

function parseProxyList(raw?: string): Array<{ host: string; port: number }> {
  if (!raw || raw.trim() === '') return [];

  return raw.split(',').map((entry) => {
    const [host, portStr] = entry.trim().split(':');
    const port = parseInt(portStr, 10);
    if (!host || isNaN(port)) {
      throw new Error(`Invalid proxy format: "${entry}". Expected host:port`);
    }
    return { host, port };
  });
}

function parseBooleanEnv(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  return value.toLowerCase() === 'true' || value === '1';
}

function parseIntEnv(value: string | undefined, defaultValue: number): number {
  if (value === undefined) return defaultValue;
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

export function loadConfig(): AppConfig {
  const raw = {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    logLevel: process.env.LOG_LEVEL ?? 'info',
    browser: {
      headless: parseBooleanEnv(process.env.BROWSER_HEADLESS, true),
      maxInstances: parseIntEnv(process.env.BROWSER_MAX_INSTANCES, 3),
    },
    rateLimit: {
      maxRequests: parseIntEnv(process.env.RATE_LIMIT_MAX_REQUESTS, 10),
      windowMs: parseIntEnv(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    },
    proxy: {
      enabled: parseBooleanEnv(process.env.PROXY_ENABLED, false),
      list: parseProxyList(process.env.PROXY_LIST),
    },
    storage: {
      type: process.env.STORAGE_TYPE ?? 'json',
      path: process.env.STORAGE_PATH ?? './output',
    },
  };

  return configSchema.parse(raw);
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
  }
  return cachedConfig;
}

export function resetConfig(): void {
  cachedConfig = null;
}
