import { isRetryable } from '../../core/errors/scraper-errors';
import logger from '../../infrastructure/logging/logger';

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Jitter factor (0 = no jitter, 1 = full jitter). Default: 1 */
  jitterFactor: number;
}

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  jitterFactor: 1,
};

/**
 * Compute exponential backoff delay with full jitter.
 *
 * Formula: min(maxDelay, baseDelay * 2^attempt) * random(1 - jitter, 1)
 * Full jitter prevents thundering herd by spreading retries evenly.
 */
export function computeDelay(attempt: number, options: RetryOptions): number {
  const exponentialDelay = Math.min(
    options.maxDelayMs,
    options.baseDelayMs * Math.pow(2, attempt),
  );

  const jitterMin = 1 - options.jitterFactor;
  const jitterMultiplier = jitterMin + Math.random() * options.jitterFactor;

  return Math.round(exponentialDelay * jitterMultiplier);
}

/**
 * Execute a function with exponential backoff retry.
 * Only retries errors that pass the isRetryable check.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {},
): Promise<T> {
  const opts: RetryOptions = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;

      if (attempt >= opts.maxRetries) break;
      if (!isRetryable(error)) break;

      const delay = computeDelay(attempt, opts);
      logger.warn('Retrying after error', {
        attempt: attempt + 1,
        maxRetries: opts.maxRetries,
        delayMs: delay,
        error: lastError.message,
      });

      await sleep(delay);
    }
  }

  throw lastError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
