import { computeDelay, withRetry, RetryOptions } from '../../src/application/strategies/retry-strategy';
import { NetworkError, TimeoutError, ParseError } from '../../src/core/errors/scraper-errors';

describe('RetryStrategy', () => {
  describe('computeDelay', () => {
    const options: RetryOptions = {
      maxRetries: 3,
      baseDelayMs: 1000,
      maxDelayMs: 30_000,
      jitterFactor: 0, // No jitter for deterministic testing
    };

    it('should compute exponential delays', () => {
      expect(computeDelay(0, options)).toBe(1000);
      expect(computeDelay(1, options)).toBe(2000);
      expect(computeDelay(2, options)).toBe(4000);
      expect(computeDelay(3, options)).toBe(8000);
    });

    it('should cap at maxDelayMs', () => {
      const result = computeDelay(20, options);
      expect(result).toBe(30_000);
    });

    it('should apply jitter within expected range', () => {
      const jitterOptions: RetryOptions = {
        ...options,
        jitterFactor: 1,
      };

      const delays = Array.from({ length: 100 }, () => computeDelay(0, jitterOptions));

      // With full jitter on 1000ms base, range should be [0, 1000]
      for (const delay of delays) {
        expect(delay).toBeGreaterThanOrEqual(0);
        expect(delay).toBeLessThanOrEqual(1000);
      }

      // Verify there's actual variance
      const unique = new Set(delays);
      expect(unique.size).toBeGreaterThan(1);
    });

    it('should have no jitter when factor is 0', () => {
      const noJitter: RetryOptions = { ...options, jitterFactor: 0 };
      const delays = Array.from({ length: 10 }, () => computeDelay(1, noJitter));
      const unique = new Set(delays);
      expect(unique.size).toBe(1);
    });
  });

  describe('withRetry', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should return immediately on success', async () => {
      const fn = jest.fn().mockResolvedValue('result');

      const promise = withRetry(fn, { maxRetries: 3, baseDelayMs: 100 });
      jest.runAllTimers();

      const result = await promise;
      expect(result).toBe('result');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should retry on retryable errors', async () => {
      const fn = jest.fn()
        .mockRejectedValueOnce(new NetworkError('Connection refused', 503))
        .mockRejectedValueOnce(new TimeoutError('http://example.com', 5000))
        .mockResolvedValue('success');

      const promise = withRetry(fn, {
        maxRetries: 3,
        baseDelayMs: 10,
        maxDelayMs: 100,
        jitterFactor: 0,
      });

      // Fast-forward through delays
      await jest.runAllTimersAsync();

      const result = await promise;
      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(3);
    });

    it('should not retry on non-retryable errors', async () => {
      const fn = jest.fn()
        .mockRejectedValue(new ParseError('Invalid HTML'));

      const promise = withRetry(fn, {
        maxRetries: 3,
        baseDelayMs: 10,
        jitterFactor: 0,
      });

      await jest.runAllTimersAsync();

      await expect(promise).rejects.toThrow(ParseError);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should throw after max retries exhausted', async () => {
      const fn = jest.fn()
        .mockRejectedValue(new NetworkError('Server Error', 500));

      const promise = withRetry(fn, {
        maxRetries: 2,
        baseDelayMs: 10,
        jitterFactor: 0,
      });

      await jest.runAllTimersAsync();

      await expect(promise).rejects.toThrow(NetworkError);
      expect(fn).toHaveBeenCalledTimes(3); // initial + 2 retries
    });

    it('should retry 429 errors', async () => {
      const fn = jest.fn()
        .mockRejectedValueOnce(new NetworkError('Too Many Requests', 429))
        .mockResolvedValue('ok');

      const promise = withRetry(fn, {
        maxRetries: 2,
        baseDelayMs: 10,
        jitterFactor: 0,
      });

      await jest.runAllTimersAsync();

      const result = await promise;
      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });
});
