import { loadConfig } from './config/config';
import { ScrapePipeline } from './application/pipeline/scrape-pipeline';
import type { PipelineConfig } from './application/pipeline/scrape-pipeline';
import { CheerioParser } from './infrastructure/parsers/cheerio-parser';
import { JsonStorage } from './infrastructure/storage/json-storage';
import { CsvStorage } from './infrastructure/storage/csv-storage';
import { SanityChecker } from './application/validators/sanity-checker';
import logger from './infrastructure/logging/logger';

// Re-export public API
export { ScrapePipeline, runPipeline } from './application/pipeline/scrape-pipeline';
export type { PipelineConfig, PipelineResult, PipelineStage } from './application/pipeline/scrape-pipeline';
export { BaseScraper } from './application/scrapers/base-scraper';
export { EcommerceScraper } from './application/scrapers/ecommerce-scraper';
export type { Product, EcommerceScraperOptions } from './application/scrapers/ecommerce-scraper';
export { PaginatedScraper } from './application/scrapers/paginated-scraper';
export type { PaginatedScraperOptions } from './application/scrapers/paginated-scraper';
export { SanityChecker } from './application/validators/sanity-checker';
export { HttpClient } from './infrastructure/http/http-client';
export { RateLimiter } from './infrastructure/http/rate-limiter';
export { BrowserManager } from './infrastructure/browser/browser-manager';
export { ProxyRotator } from './infrastructure/browser/proxy-rotator';
export { CheerioParser } from './infrastructure/parsers/cheerio-parser';
export { JsonParser } from './infrastructure/parsers/json-parser';
export { JsonStorage } from './infrastructure/storage/json-storage';
export { CsvStorage } from './infrastructure/storage/csv-storage';
export { withRetry, computeDelay } from './application/strategies/retry-strategy';
export type { RetryOptions } from './application/strategies/retry-strategy';
export * from './core/errors/scraper-errors';
export * from './core/interfaces/scraper.interface';
export * from './core/interfaces/parser.interface';
export * from './core/interfaces/storage.interface';
export * from './core/interfaces/validator.interface';
export * from './core/entities/scrape-result';
export * from './core/entities/scrape-job';
export { loadConfig, getConfig } from './config/config';
export type { AppConfig } from './config/config';

/**
 * Demo: run a pipeline-based scrape when executed directly.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  logger.info('Web Scraper Toolkit starting', { env: config.nodeEnv });

  // Example pipeline configuration
  const scraperConfig = {
    baseUrl: 'https://example.com',
    maxRetries: config.rateLimit.maxRequests > 0 ? 3 : 1,
    retryDelayMs: 1000,
    timeoutMs: 30_000,
    rateLimit: config.rateLimit,
  };

  type DemoItem = Record<string, unknown>;
  const parser = new CheerioParser<DemoItem>();
  const storage = config.storage.type === 'csv'
    ? new CsvStorage<DemoItem>()
    : new JsonStorage<DemoItem>();
  const validator = new SanityChecker<DemoItem>();

  const pipelineConfig: PipelineConfig<DemoItem> = {
    scraperConfig,
    parser,
    parseOptions: { selector: 'h1' },
    validator,
    validatorConfig: {
      fieldRules: [
        { field: 'text', type: 'string', required: true },
      ],
    },
    storage,
    storageOptions: {
      outputPath: config.storage.path,
      filename: `scrape-${Date.now()}`,
    },
  };

  const pipeline = new ScrapePipeline(pipelineConfig);

  pipeline.on('stage', (stage: string) => {
    logger.info(`Pipeline stage: ${stage}`);
  });

  pipeline.on('complete', () => {
    logger.info('Pipeline finished successfully');
  });

  try {
    const result = await pipeline.run();
    logger.info('Scrape result', {
      success: result.success,
      items: result.data.length,
      durationMs: result.meta.durationMs,
    });
  } catch (error) {
    logger.error('Pipeline failed', { error: (error as Error).message });
    process.exit(1);
  }
}

// Only run main when executed directly
const isMainModule = require.main === module;
if (isMainModule) {
  main().catch((err) => {
    logger.error('Unhandled error', { error: (err as Error).message });
    process.exit(1);
  });
}
