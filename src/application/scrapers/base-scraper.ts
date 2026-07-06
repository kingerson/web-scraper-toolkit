import { EventEmitter } from 'events';
import { IScraper, IScraperConfig, ValidationResult } from '../../core/interfaces/scraper.interface';
import { ScrapedData, createScrapedData } from '../../core/entities/scrape-result';
import { ScrapeJob } from '../../core/entities/scrape-job';
import { CircuitBreakerOpenError } from '../../core/errors/scraper-errors';
import { withRetry, RetryOptions } from '../strategies/retry-strategy';
import logger, { generateCorrelationId, withCorrelation } from '../../infrastructure/logging/logger';

export interface ScraperMetrics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalDurationMs: number;
  avgResponseMs: number;
  circuitBreakerTrips: number;
}

enum CircuitState {
  CLOSED = 'closed',
  OPEN = 'open',
  HALF_OPEN = 'half-open',
}

export abstract class BaseScraper<T> extends EventEmitter implements IScraper<T> {
  protected aborted = false;
  private circuitState: CircuitState = CircuitState.CLOSED;
  private consecutiveFailures = 0;
  private lastFailureTime = 0;
  private readonly circuitThreshold: number;
  private readonly circuitCooldownMs: number;
  private readonly metrics: ScraperMetrics = {
    totalRequests: 0,
    successfulRequests: 0,
    failedRequests: 0,
    totalDurationMs: 0,
    avgResponseMs: 0,
    circuitBreakerTrips: 0,
  };

  constructor(options: { circuitThreshold?: number; circuitCooldownMs?: number } = {}) {
    super();
    this.circuitThreshold = options.circuitThreshold ?? 5;
    this.circuitCooldownMs = options.circuitCooldownMs ?? 30_000;
  }

  async scrape(config: IScraperConfig): Promise<ScrapedData<T>> {
    const correlationId = generateCorrelationId();
    const log = withCorrelation(logger, correlationId);
    const job = new ScrapeJob(config.baseUrl, config.maxRetries);

    this.emit('job:start', job);
    job.start();
    log.info('Scrape started', { url: config.baseUrl });

    try {
      this.checkCircuit();
      await this.beforeScrape(config);

      const retryOptions: Partial<RetryOptions> = {
        maxRetries: config.maxRetries,
        baseDelayMs: config.retryDelayMs,
      };

      const start = Date.now();

      const data = await withRetry(async () => {
        this.checkCircuit();
        if (this.aborted) throw new Error('Scrape aborted');

        job.incrementRequests();
        this.metrics.totalRequests++;

        return this.execute(config, correlationId);
      }, retryOptions);

      const durationMs = Date.now() - start;

      this.recordSuccess(durationMs);
      job.complete(data.length);
      job.addBytes(JSON.stringify(data).length);

      const result = createScrapedData<T>({
        data,
        url: config.baseUrl,
        durationMs,
        statusCode: 200,
        retries: job.retries,
        correlationId,
        raw: undefined,
      });

      await this.afterScrape(result);
      this.emit('job:complete', job);

      log.info('Scrape completed', {
        items: data.length,
        durationMs,
        retries: job.retries,
      });

      return result;
    } catch (error) {
      this.recordFailure();
      job.fail(error as Error);
      this.emit('job:error', job, error);

      await this.onError(error as Error, config);

      log.error('Scrape failed', {
        url: config.baseUrl,
        error: (error as Error).message,
        retries: job.retries,
      });

      throw error;
    }
  }

  async validate(_data: ScrapedData<T>): Promise<ValidationResult> {
    // Default implementation — subclasses can override for specific validation
    return {
      valid: true,
      errors: [],
      warnings: [],
      stats: {
        totalRows: _data.data.length,
        validRows: _data.data.length,
        invalidRows: 0,
        nullFields: 0,
        duplicates: 0,
        checksDuration: 0,
      },
    };
  }

  async abort(): Promise<void> {
    this.aborted = true;
    this.emit('abort');
    logger.info('Scrape abort requested');
  }

  getMetrics(): ScraperMetrics {
    return { ...this.metrics };
  }

  /**
   * Subclasses implement this to perform the actual scraping logic.
   */
  protected abstract execute(config: IScraperConfig, correlationId: string): Promise<T[]>;

  /**
   * Hook: called before scrape execution.
   */
  protected async beforeScrape(_config: IScraperConfig): Promise<void> {
    // Override in subclass
  }

  /**
   * Hook: called after successful scrape.
   */
  protected async afterScrape(_result: ScrapedData<T>): Promise<void> {
    // Override in subclass
  }

  /**
   * Hook: called on scrape error.
   */
  protected async onError(_error: Error, _config: IScraperConfig): Promise<void> {
    // Override in subclass
  }

  private checkCircuit(): void {
    if (this.circuitState === CircuitState.OPEN) {
      const elapsed = Date.now() - this.lastFailureTime;
      if (elapsed < this.circuitCooldownMs) {
        throw new CircuitBreakerOpenError(this.circuitCooldownMs - elapsed);
      }
      // Transition to half-open
      this.circuitState = CircuitState.HALF_OPEN;
      logger.info('Circuit breaker half-open, attempting recovery');
    }
  }

  private recordSuccess(durationMs: number): void {
    this.metrics.successfulRequests++;
    this.metrics.totalDurationMs += durationMs;
    this.metrics.avgResponseMs =
      this.metrics.totalDurationMs / this.metrics.successfulRequests;

    if (this.circuitState === CircuitState.HALF_OPEN) {
      this.circuitState = CircuitState.CLOSED;
      this.consecutiveFailures = 0;
      logger.info('Circuit breaker closed after successful recovery');
    } else {
      this.consecutiveFailures = 0;
    }
  }

  private recordFailure(): void {
    this.consecutiveFailures++;
    this.lastFailureTime = Date.now();
    this.metrics.failedRequests++;

    if (this.consecutiveFailures >= this.circuitThreshold) {
      this.circuitState = CircuitState.OPEN;
      this.metrics.circuitBreakerTrips++;
      logger.warn('Circuit breaker opened', {
        consecutiveFailures: this.consecutiveFailures,
        cooldownMs: this.circuitCooldownMs,
      });
    }
  }
}
