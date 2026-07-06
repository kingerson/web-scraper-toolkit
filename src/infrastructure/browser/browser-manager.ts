import puppeteer, { Browser, Page } from 'puppeteer';
import { applyStealthSettings } from './stealth-plugin';
import logger from '../logging/logger';

export interface BrowserManagerOptions {
  headless: boolean;
  maxInstances: number;
  args?: string[];
}

const DEFAULT_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--disable-features=IsolateOrigins,site-per-process',
  '--disable-blink-features=AutomationControlled',
];

export class BrowserManager {
  private readonly browsers: Browser[] = [];
  private readonly options: BrowserManagerOptions;
  private shuttingDown = false;

  constructor(options: Partial<BrowserManagerOptions> = {}) {
    this.options = {
      headless: options.headless ?? true,
      maxInstances: options.maxInstances ?? 3,
      args: options.args ?? DEFAULT_ARGS,
    };
  }

  /**
   * Launch a new browser instance if under the pool limit.
   */
  async launch(): Promise<Browser> {
    if (this.shuttingDown) {
      throw new Error('BrowserManager is shutting down');
    }

    if (this.browsers.length >= this.options.maxInstances) {
      logger.warn('Browser pool at capacity', {
        current: this.browsers.length,
        max: this.options.maxInstances,
      });
      // Return existing browser with least pages (round-robin reuse)
      return this.getLeastLoadedBrowser();
    }

    const browser = await puppeteer.launch({
      headless: this.options.headless,
      args: this.options.args,
    });

    this.browsers.push(browser);

    browser.on('disconnected', () => {
      const idx = this.browsers.indexOf(browser);
      if (idx !== -1) {
        this.browsers.splice(idx, 1);
      }
      logger.info('Browser disconnected', { remaining: this.browsers.length });
    });

    logger.info('Browser launched', { totalInstances: this.browsers.length });
    return browser;
  }

  /**
   * Create a new page with stealth settings applied.
   */
  async newPage(browser?: Browser): Promise<Page> {
    const target = browser ?? (await this.launch());
    const page = await target.newPage();

    await applyStealthSettings(page);

    // Prevent memory leaks by limiting page lifecycle
    page.setDefaultNavigationTimeout(30_000);
    page.setDefaultTimeout(15_000);

    return page;
  }

  /**
   * Close a page and clean up resources.
   */
  async closePage(page: Page): Promise<void> {
    try {
      if (!page.isClosed()) {
        await page.close();
      }
    } catch (error) {
      logger.warn('Error closing page', { error: (error as Error).message });
    }
  }

  /**
   * Gracefully shut down all browser instances.
   */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    logger.info('Shutting down browser manager', { instances: this.browsers.length });

    const closePromises = this.browsers.map(async (browser) => {
      try {
        await browser.close();
      } catch (error) {
        logger.warn('Error closing browser', { error: (error as Error).message });
      }
    });

    await Promise.allSettled(closePromises);
    this.browsers.length = 0;
    logger.info('All browsers closed');
  }

  get activeInstances(): number {
    return this.browsers.length;
  }

  private async getLeastLoadedBrowser(): Promise<Browser> {
    let leastLoaded = this.browsers[0];
    let minPages = Infinity;

    for (const browser of this.browsers) {
      const pages = await browser.pages();
      if (pages.length < minPages) {
        minPages = pages.length;
        leastLoaded = browser;
      }
    }

    return leastLoaded;
  }
}
