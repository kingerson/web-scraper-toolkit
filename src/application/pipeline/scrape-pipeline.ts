import { EventEmitter } from 'events';
import { IScraperConfig, ValidationResult } from '../../core/interfaces/scraper.interface';
import { IParser, ParseOptions } from '../../core/interfaces/parser.interface';
import { IStorage, StorageOptions, StorageResult } from '../../core/interfaces/storage.interface';
import { IDataValidator, SanityCheckConfig } from '../../core/interfaces/validator.interface';
import { HttpClient, HttpResponse } from '../../infrastructure/http/http-client';
import { withRetry, RetryOptions } from '../strategies/retry-strategy';
import logger, { generateCorrelationId, withCorrelation } from '../../infrastructure/logging/logger';

export type PipelineStage =
  | 'configure'
  | 'connect'
  | 'fetch'
  | 'parse'
  | 'validate'
  | 'transform'
  | 'store'
  | 'report';

export interface PipelineResult<T> {
  success: boolean;
  data: T[];
  validation?: ValidationResult;
  storage?: StorageResult;
  meta: {
    correlationId: string;
    durationMs: number;
    stages: Array<{ stage: PipelineStage; durationMs: number; status: 'ok' | 'error' }>;
  };
}

export interface PipelineConfig<T> {
  scraperConfig: IScraperConfig;
  parser: IParser<T>;
  parseOptions: ParseOptions;
  validator?: IDataValidator<T>;
  validatorConfig?: SanityCheckConfig;
  storage?: IStorage<T>;
  storageOptions?: StorageOptions;
  transform?: (data: T[]) => T[] | Promise<T[]>;
  retryOptions?: Partial<RetryOptions>;
}

export class ScrapePipeline<T> extends EventEmitter {
  private readonly config: PipelineConfig<T>;
  private httpClient: HttpClient | null = null;

  constructor(config: PipelineConfig<T>) {
    super();
    this.config = config;
  }

  async run(): Promise<PipelineResult<T>> {
    const correlationId = generateCorrelationId();
    const log = withCorrelation(logger, correlationId);
    const start = Date.now();
    const stages: PipelineResult<T>['meta']['stages'] = [];

    let data: T[] = [];
    let validation: ValidationResult | undefined;
    let storage: StorageResult | undefined;

    try {
      // Stage: Configure
      const configureStart = Date.now();
      this.emit('stage', 'configure');
      log.info('Pipeline starting', { url: this.config.scraperConfig.baseUrl });
      stages.push({ stage: 'configure', durationMs: Date.now() - configureStart, status: 'ok' });

      // Stage: Connect
      const connectStart = Date.now();
      this.emit('stage', 'connect');
      this.httpClient = new HttpClient(this.config.scraperConfig);
      stages.push({ stage: 'connect', durationMs: Date.now() - connectStart, status: 'ok' });

      // Stage: Fetch
      const fetchStart = Date.now();
      this.emit('stage', 'fetch');
      const response = await this.fetchWithRetry(
        this.config.scraperConfig.baseUrl,
        correlationId,
      );
      stages.push({ stage: 'fetch', durationMs: Date.now() - fetchStart, status: 'ok' });

      // Stage: Parse
      const parseStart = Date.now();
      this.emit('stage', 'parse');
      data = await this.config.parser.parse(response.data, this.config.parseOptions);
      log.info('Parsed data', { itemCount: data.length });
      stages.push({ stage: 'parse', durationMs: Date.now() - parseStart, status: 'ok' });

      // Stage: Validate
      if (this.config.validator && this.config.validatorConfig) {
        const validateStart = Date.now();
        this.emit('stage', 'validate');
        validation = await this.config.validator.validate(data, this.config.validatorConfig);
        log.info('Validation complete', {
          valid: validation.valid,
          errors: validation.errors.length,
          warnings: validation.warnings.length,
        });
        stages.push({ stage: 'validate', durationMs: Date.now() - validateStart, status: 'ok' });
      }

      // Stage: Transform
      if (this.config.transform) {
        const transformStart = Date.now();
        this.emit('stage', 'transform');
        data = await this.config.transform(data);
        log.info('Transform complete', { itemCount: data.length });
        stages.push({ stage: 'transform', durationMs: Date.now() - transformStart, status: 'ok' });
      }

      // Stage: Store
      if (this.config.storage && this.config.storageOptions) {
        const storeStart = Date.now();
        this.emit('stage', 'store');
        storage = await this.config.storage.save(data, this.config.storageOptions);
        log.info('Data stored', {
          path: storage.path,
          rows: storage.rowsWritten,
          bytes: storage.bytesWritten,
        });
        stages.push({ stage: 'store', durationMs: Date.now() - storeStart, status: 'ok' });
      }

      // Stage: Report
      const reportStart = Date.now();
      this.emit('stage', 'report');
      const result = this.buildResult(true, data, validation, storage, correlationId, start, stages);
      this.emit('complete', result);
      stages.push({ stage: 'report', durationMs: Date.now() - reportStart, status: 'ok' });

      log.info('Pipeline completed', {
        items: data.length,
        durationMs: Date.now() - start,
        stagesCompleted: stages.length,
      });

      return result;
    } catch (error) {
      const failedStage = stages.length > 0 ? stages[stages.length - 1].stage : 'configure';
      log.error('Pipeline failed', {
        stage: failedStage,
        error: (error as Error).message,
        durationMs: Date.now() - start,
      });

      const result = this.buildResult(false, data, validation, storage, correlationId, start, stages);
      this.emit('error', error, result);

      throw error;
    }
  }

  private async fetchWithRetry(url: string, correlationId: string): Promise<HttpResponse> {
    return withRetry(
      () => this.httpClient!.get(url, correlationId),
      this.config.retryOptions,
    );
  }

  private buildResult(
    success: boolean,
    data: T[],
    validation: ValidationResult | undefined,
    storage: StorageResult | undefined,
    correlationId: string,
    startTime: number,
    stages: PipelineResult<T>['meta']['stages'],
  ): PipelineResult<T> {
    return {
      success,
      data,
      validation,
      storage,
      meta: {
        correlationId,
        durationMs: Date.now() - startTime,
        stages,
      },
    };
  }
}

/**
 * Convenience function to create and run a pipeline.
 */
export async function runPipeline<T>(config: PipelineConfig<T>): Promise<PipelineResult<T>> {
  const pipeline = new ScrapePipeline(config);
  return pipeline.run();
}
