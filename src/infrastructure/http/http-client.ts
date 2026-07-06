import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { CookieJar } from 'tough-cookie';
import { RateLimiter } from './rate-limiter';
import { NetworkError, TimeoutError } from '../../core/errors/scraper-errors';
import { IScraperConfig } from '../../core/interfaces/scraper.interface';
import logger, { withCorrelation } from '../logging/logger';

// axios-cookiejar-support augments AxiosRequestConfig with `jar`
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { wrapper } = require('axios-cookiejar-support') as { wrapper: <T>(instance: T) => T };

export interface HttpResponse {
  data: string;
  statusCode: number;
  headers: Record<string, string>;
  durationMs: number;
}

export class HttpClient {
  private readonly client: AxiosInstance;
  private readonly rateLimiter: RateLimiter;
  private readonly cookieJar: CookieJar;

  constructor(config: IScraperConfig) {
    this.cookieJar = new CookieJar();
    this.rateLimiter = new RateLimiter(
      config.rateLimit.maxRequests,
      config.rateLimit.windowMs,
    );

    const axiosConfig: AxiosRequestConfig & { jar?: CookieJar; withCredentials?: boolean } = {
      baseURL: config.baseUrl,
      timeout: config.timeoutMs,
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'Cache-Control': 'no-cache',
        ...config.headers,
      },
      maxRedirects: 5,
      validateStatus: (status: number) => status < 500,
      jar: this.cookieJar,
      withCredentials: true,
    };

    if (config.proxy) {
      axiosConfig.proxy = {
        host: config.proxy.host,
        port: config.proxy.port,
        auth: config.proxy.auth
          ? { username: config.proxy.auth.user, password: config.proxy.auth.pass }
          : undefined,
      };
    }

    this.client = wrapper(axios.create(axiosConfig));
  }

  async get(url: string, correlationId: string): Promise<HttpResponse> {
    const log = withCorrelation(logger, correlationId);
    const domain = this.extractDomain(url);

    await this.rateLimiter.acquire(domain);

    const start = Date.now();
    log.debug('HTTP GET', { url });

    try {
      const response: AxiosResponse<string> = await this.client.get(url, {
        responseType: 'text',
      });

      const durationMs = Date.now() - start;

      log.debug('HTTP response', {
        url,
        status: response.status,
        durationMs,
        bytes: response.data.length,
      });

      return {
        data: response.data,
        statusCode: response.status,
        headers: response.headers as Record<string, string>,
        durationMs,
      };
    } catch (error) {
      const durationMs = Date.now() - start;

      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          throw new TimeoutError(url, durationMs, { correlationId });
        }
        throw new NetworkError(
          error.message,
          error.response?.status,
          url,
          { correlationId, code: error.code },
        );
      }
      throw error;
    }
  }

  /**
   * Get current cookies for a URL.
   */
  async getCookies(url: string): Promise<string> {
    return this.cookieJar.getCookieString(url);
  }

  /**
   * Set a cookie for a URL.
   */
  async setCookie(url: string, cookie: string): Promise<void> {
    await this.cookieJar.setCookie(cookie, url);
  }

  private extractDomain(url: string): string {
    try {
      const parsed = new URL(url, 'http://localhost');
      return parsed.hostname;
    } catch {
      return 'default';
    }
  }
}
