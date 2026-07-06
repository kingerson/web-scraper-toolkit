import { Page } from 'puppeteer';
import { IScraperConfig } from '../../core/interfaces/scraper.interface';
import { BrowserManager } from '../../infrastructure/browser/browser-manager';
import { BaseScraper } from './base-scraper';
import { humanDelay, humanScroll, acceptCookies, randomizeViewport } from '../strategies/anti-bot-strategy';
import logger, { withCorrelation } from '../../infrastructure/logging/logger';

export interface PaginatedScraperOptions<T> {
  /** Extract items from the current page */
  extractItems: (page: Page) => Promise<T[]>;
  /** Click next page or return false if no more pages */
  goToNextPage?: (page: Page) => Promise<boolean>;
  /** Alternatively, use infinite scroll */
  useInfiniteScroll?: boolean;
  /** Maximum pages / scroll iterations */
  maxIterations?: number;
  /** Wait for this selector before extracting */
  waitForSelector?: string;
  /** Maximum time to wait for content to load (ms) */
  contentTimeout?: number;
}

export class PaginatedScraper<T> extends BaseScraper<T> {
  private readonly options: PaginatedScraperOptions<T>;
  private readonly browserManager: BrowserManager;

  constructor(
    options: PaginatedScraperOptions<T>,
    browserManagerOptions?: { headless?: boolean; maxInstances?: number },
  ) {
    super();
    this.options = options;
    this.browserManager = new BrowserManager(browserManagerOptions);
  }

  protected async execute(config: IScraperConfig, correlationId: string): Promise<T[]> {
    const log = withCorrelation(logger, correlationId);
    const page = await this.browserManager.newPage();
    const allItems: T[] = [];

    try {
      await randomizeViewport(page);
      log.info('Navigating to URL', { url: config.baseUrl });

      await page.goto(config.baseUrl, {
        waitUntil: 'networkidle2',
        timeout: config.timeoutMs,
      });

      // Try to accept cookie banners
      await acceptCookies(page);
      await humanDelay(1000, 300);

      if (this.options.waitForSelector) {
        await page.waitForSelector(this.options.waitForSelector, {
          timeout: this.options.contentTimeout ?? 10_000,
        });
      }

      const maxIterations = this.options.maxIterations ?? 10;

      for (let iteration = 0; iteration < maxIterations; iteration++) {
        if (this.aborted) break;

        const items = await this.options.extractItems(page);
        allItems.push(...items);

        log.info('Items extracted', {
          iteration,
          itemsThisPage: items.length,
          totalItems: allItems.length,
        });

        this.emit('page:complete', {
          page: iteration + 1,
          items: items.length,
          total: allItems.length,
        });

        // Determine how to go to next page
        if (this.options.useInfiniteScroll) {
          const previousHeight = await page.evaluate(() => document.body.scrollHeight);
          await humanScroll(page);
          await humanDelay(1500, 500);

          const newHeight = await page.evaluate(() => document.body.scrollHeight);
          if (newHeight === previousHeight) {
            log.info('Infinite scroll: no new content, stopping');
            break;
          }
        } else if (this.options.goToNextPage) {
          const hasNext = await this.options.goToNextPage(page);
          if (!hasNext) {
            log.info('No more pages');
            break;
          }

          await humanDelay(2000, 600);

          if (this.options.waitForSelector) {
            await page.waitForSelector(this.options.waitForSelector, {
              timeout: this.options.contentTimeout ?? 10_000,
            });
          }
        } else {
          break;
        }
      }
    } finally {
      await this.browserManager.closePage(page);
    }

    return allItems;
  }

  async abort(): Promise<void> {
    await super.abort();
    await this.browserManager.shutdown();
  }
}
