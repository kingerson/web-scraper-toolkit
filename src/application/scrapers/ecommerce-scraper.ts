import { IScraperConfig } from '../../core/interfaces/scraper.interface';
import { HttpClient } from '../../infrastructure/http/http-client';
import { CheerioParser } from '../../infrastructure/parsers/cheerio-parser';
import { BaseScraper } from './base-scraper';
import logger, { withCorrelation } from '../../infrastructure/logging/logger';
import { humanDelay } from '../strategies/anti-bot-strategy';

export interface Product {
  name: string;
  price: number;
  currency: string;
  url: string;
  imageUrl: string;
  rating?: number;
  reviewCount?: number;
  inStock: boolean;
}

export interface EcommerceScraperOptions {
  /** CSS selector for product cards */
  productSelector: string;
  /** Transform function to extract product data from a parsed element */
  extractProduct: (raw: unknown) => Product | null;
  /** Maximum pages to scrape */
  maxPages?: number;
  /** URL pattern for pagination. Use {page} as placeholder */
  paginationPattern?: string;
}

export class EcommerceScraper extends BaseScraper<Product> {
  private readonly options: EcommerceScraperOptions;
  private httpClient: HttpClient | null = null;

  constructor(options: EcommerceScraperOptions) {
    super();
    this.options = options;
  }

  protected async beforeScrape(config: IScraperConfig): Promise<void> {
    this.httpClient = new HttpClient(config);
  }

  protected async execute(config: IScraperConfig, correlationId: string): Promise<Product[]> {
    const log = withCorrelation(logger, correlationId);
    const parser = new CheerioParser<Product>();
    const allProducts: Product[] = [];
    const maxPages = this.options.maxPages ?? 1;

    for (let page = 1; page <= maxPages; page++) {
      if (this.aborted) break;

      const url = this.buildPageUrl(config.baseUrl, page);
      log.info('Fetching page', { page, url });

      const response = await this.httpClient!.get(url, correlationId);

      const products = await parser.parse(response.data, {
        selector: this.options.productSelector,
        transform: this.options.extractProduct,
        filter: (item) => item !== null,
      });

      if (products.length === 0) {
        log.info('No more products found, stopping pagination', { page });
        break;
      }

      allProducts.push(...products);
      log.info('Page scraped', { page, productsFound: products.length });

      this.emit('page:complete', { page, products: products.length, total: allProducts.length });

      // Human-like delay between pages
      if (page < maxPages) {
        await humanDelay(2000, 800);
      }
    }

    return allProducts;
  }

  private buildPageUrl(baseUrl: string, page: number): string {
    if (this.options.paginationPattern) {
      return this.options.paginationPattern.replace('{page}', String(page));
    }
    const separator = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${separator}page=${page}`;
  }
}
