/**
 * Token bucket rate limiter with per-domain support.
 *
 * Each domain gets its own bucket. Tokens refill at a constant rate.
 * When empty, callers wait until a token becomes available.
 */
export class RateLimiter {
  private readonly buckets: Map<string, TokenBucket> = new Map();
  private readonly maxTokens: number;
  private readonly refillRateMs: number;

  /**
   * @param maxTokens - Maximum tokens per bucket
   * @param windowMs - Time window for the full token allocation
   */
  constructor(maxTokens: number, windowMs: number) {
    this.maxTokens = maxTokens;
    this.refillRateMs = windowMs / maxTokens;
  }

  /**
   * Acquire a token for a domain. Resolves when a token is available.
   */
  async acquire(domain: string = 'default'): Promise<void> {
    let bucket = this.buckets.get(domain);
    if (!bucket) {
      bucket = new TokenBucket(this.maxTokens, this.refillRateMs);
      this.buckets.set(domain, bucket);
    }

    await bucket.acquire();
  }

  /**
   * Get current token count for a domain.
   */
  getAvailableTokens(domain: string = 'default'): number {
    const bucket = this.buckets.get(domain);
    return bucket ? bucket.availableTokens : this.maxTokens;
  }

  /**
   * Get estimated wait time in ms for a domain. Returns 0 if a token is available.
   */
  getWaitTime(domain: string = 'default'): number {
    const bucket = this.buckets.get(domain);
    return bucket ? bucket.estimatedWaitMs : 0;
  }

  /**
   * Reset all buckets.
   */
  reset(): void {
    this.buckets.clear();
  }
}

class TokenBucket {
  private tokens: number;
  private lastRefill: number;
  private readonly maxTokens: number;
  private readonly refillRateMs: number;
  private readonly queue: Array<() => void> = [];

  constructor(maxTokens: number, refillRateMs: number) {
    this.maxTokens = maxTokens;
    this.tokens = maxTokens;
    this.refillRateMs = refillRateMs;
    this.lastRefill = Date.now();
  }

  async acquire(): Promise<void> {
    this.refill();

    if (this.tokens >= 1) {
      this.tokens--;
      return;
    }

    return new Promise<void>((resolve) => {
      this.queue.push(resolve);
      setTimeout(() => this.processQueue(), this.refillRateMs);
    });
  }

  get availableTokens(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  get estimatedWaitMs(): number {
    this.refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil((1 - this.tokens) * this.refillRateMs);
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = now - this.lastRefill;
    const tokensToAdd = elapsed / this.refillRateMs;

    this.tokens = Math.min(this.maxTokens, this.tokens + tokensToAdd);
    this.lastRefill = now;
  }

  private processQueue(): void {
    this.refill();
    while (this.queue.length > 0 && this.tokens >= 1) {
      this.tokens--;
      const resolve = this.queue.shift();
      resolve?.();
    }

    if (this.queue.length > 0) {
      setTimeout(() => this.processQueue(), this.refillRateMs);
    }
  }
}
