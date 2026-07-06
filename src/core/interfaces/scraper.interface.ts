import { ScrapedData } from '../entities/scrape-result';

export interface ProxyConfig {
  host: string;
  port: number;
  auth?: { user: string; pass: string };
}

export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export interface IScraperConfig {
  baseUrl: string;
  maxRetries: number;
  retryDelayMs: number;
  timeoutMs: number;
  rateLimit: RateLimitConfig;
  proxy?: ProxyConfig;
  headers?: Record<string, string>;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationWarning[];
  stats: ValidationStats;
}

export interface ValidationIssue {
  field: string;
  message: string;
  severity: 'error';
  row?: number;
}

export interface ValidationWarning {
  field: string;
  message: string;
  severity: 'warning';
  row?: number;
}

export interface ValidationStats {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  nullFields: number;
  duplicates: number;
  checksDuration: number;
}

export interface IScraper<T> {
  scrape(config: IScraperConfig): Promise<ScrapedData<T>>;
  validate(data: ScrapedData<T>): Promise<ValidationResult>;
  abort(): Promise<void>;
}
