export class ScraperError extends Error {
  public readonly timestamp: Date;
  public readonly context: Record<string, unknown>;

  constructor(
    message: string,
    public readonly code: string,
    context: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ScraperError';
    this.timestamp = new Date();
    this.context = context;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class NetworkError extends ScraperError {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly url?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'NETWORK_ERROR', { ...context, statusCode, url });
    this.name = 'NetworkError';
  }
}

export class TimeoutError extends ScraperError {
  constructor(
    public readonly url: string,
    public readonly timeoutMs: number,
    context: Record<string, unknown> = {},
  ) {
    super(`Request to ${url} timed out after ${timeoutMs}ms`, 'TIMEOUT_ERROR', {
      ...context,
      url,
      timeoutMs,
    });
    this.name = 'TimeoutError';
  }
}

export class RateLimitError extends ScraperError {
  constructor(
    public readonly retryAfterMs?: number,
    context: Record<string, unknown> = {},
  ) {
    super(
      `Rate limit exceeded${retryAfterMs ? `. Retry after ${retryAfterMs}ms` : ''}`,
      'RATE_LIMIT_ERROR',
      { ...context, retryAfterMs },
    );
    this.name = 'RateLimitError';
  }
}

export class BotDetectionError extends ScraperError {
  constructor(
    message: string = 'Bot detection triggered',
    public readonly detectionType?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'BOT_DETECTION', { ...context, detectionType });
    this.name = 'BotDetectionError';
  }
}

export class CircuitBreakerOpenError extends ScraperError {
  constructor(
    public readonly cooldownMs: number,
    context: Record<string, unknown> = {},
  ) {
    super(
      `Circuit breaker is open. Cooldown: ${cooldownMs}ms`,
      'CIRCUIT_BREAKER_OPEN',
      { ...context, cooldownMs },
    );
    this.name = 'CircuitBreakerOpenError';
  }
}

export class ParseError extends ScraperError {
  constructor(
    message: string,
    public readonly selector?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'PARSE_ERROR', { ...context, selector });
    this.name = 'ParseError';
  }
}

export class ValidationError extends ScraperError {
  constructor(
    message: string,
    public readonly field?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'VALIDATION_ERROR', { ...context, field });
    this.name = 'ValidationError';
  }
}

export class StorageError extends ScraperError {
  constructor(
    message: string,
    public readonly path?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'STORAGE_ERROR', { ...context, path });
    this.name = 'StorageError';
  }
}

export class ProxyError extends ScraperError {
  constructor(
    message: string,
    public readonly proxyHost?: string,
    context: Record<string, unknown> = {},
  ) {
    super(message, 'PROXY_ERROR', { ...context, proxyHost });
    this.name = 'ProxyError';
  }
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof RateLimitError) return true;
  if (error instanceof TimeoutError) return true;
  if (error instanceof NetworkError) {
    const status = error.statusCode;
    if (!status) return true;
    return status >= 500 || status === 429;
  }
  if (error instanceof ProxyError) return true;
  return false;
}
