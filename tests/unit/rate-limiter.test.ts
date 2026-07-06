import { RateLimiter } from '../../src/infrastructure/http/rate-limiter';

describe('RateLimiter', () => {
  describe('basic token bucket', () => {
    it('should allow requests up to max tokens', async () => {
      const limiter = new RateLimiter(5, 5000);

      // Should allow 5 immediate requests
      for (let i = 0; i < 5; i++) {
        const start = Date.now();
        await limiter.acquire('test.com');
        const elapsed = Date.now() - start;
        expect(elapsed).toBeLessThan(50);
      }
    });

    it('should report available tokens correctly', () => {
      const limiter = new RateLimiter(10, 10_000);
      expect(limiter.getAvailableTokens('new-domain.com')).toBe(10);
    });

    it('should delay when bucket is empty', async () => {
      // 2 tokens, refills over 2000ms (1 token per 1000ms)
      const limiter = new RateLimiter(2, 2000);

      // Consume both tokens immediately
      await limiter.acquire('slow.com');
      await limiter.acquire('slow.com');

      // Third request should wait
      const start = Date.now();
      await limiter.acquire('slow.com');
      const elapsed = Date.now() - start;

      // Should wait approximately 1000ms (one refill interval)
      expect(elapsed).toBeGreaterThanOrEqual(800);
      expect(elapsed).toBeLessThan(1500);
    }, 10_000);

    it('should maintain separate buckets per domain', async () => {
      const limiter = new RateLimiter(2, 2000);

      // Exhaust one domain
      await limiter.acquire('domain-a.com');
      await limiter.acquire('domain-a.com');

      // Second domain should still have tokens
      const start = Date.now();
      await limiter.acquire('domain-b.com');
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(50);
    });

    it('should refill tokens over time', async () => {
      const limiter = new RateLimiter(2, 1000);

      // Exhaust tokens
      await limiter.acquire('refill.com');
      await limiter.acquire('refill.com');

      expect(limiter.getAvailableTokens('refill.com')).toBe(0);

      // Wait for refill
      await new Promise((resolve) => setTimeout(resolve, 600));

      // Should have refilled at least 1 token
      expect(limiter.getAvailableTokens('refill.com')).toBeGreaterThanOrEqual(1);
    }, 5000);
  });

  describe('wait time estimation', () => {
    it('should return 0 when tokens are available', () => {
      const limiter = new RateLimiter(5, 5000);
      expect(limiter.getWaitTime('fresh.com')).toBe(0);
    });

    it('should estimate wait time when tokens depleted', async () => {
      const limiter = new RateLimiter(1, 2000);
      await limiter.acquire('wait.com');

      const waitTime = limiter.getWaitTime('wait.com');
      expect(waitTime).toBeGreaterThan(0);
      expect(waitTime).toBeLessThanOrEqual(2000);
    });
  });

  describe('reset', () => {
    it('should clear all buckets on reset', async () => {
      const limiter = new RateLimiter(2, 10_000);
      await limiter.acquire('a.com');
      await limiter.acquire('b.com');

      limiter.reset();

      // Should have fresh buckets
      expect(limiter.getAvailableTokens('a.com')).toBe(2);
      expect(limiter.getAvailableTokens('b.com')).toBe(2);
    });
  });

  describe('high concurrency', () => {
    it('should handle concurrent acquires gracefully', async () => {
      const limiter = new RateLimiter(5, 5000);

      // Fire 10 concurrent requests — 5 should resolve immediately, 5 should wait
      const promises = Array.from({ length: 10 }, () => limiter.acquire('concurrent.com'));

      const start = Date.now();
      await Promise.all(promises);
      const elapsed = Date.now() - start;

      // First 5 immediate, remaining 5 need to wait for refill
      // With 5000ms window / 5 tokens = 1000ms per token
      expect(elapsed).toBeGreaterThanOrEqual(800);
    }, 15_000);
  });
});
