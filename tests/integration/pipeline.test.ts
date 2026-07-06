import { ScrapePipeline, PipelineConfig } from '../../src/application/pipeline/scrape-pipeline';
import { IParser, ParseOptions } from '../../src/core/interfaces/parser.interface';
import { IStorage, StorageOptions, StorageResult } from '../../src/core/interfaces/storage.interface';
import { SanityChecker } from '../../src/application/validators/sanity-checker';
import { IScraperConfig } from '../../src/core/interfaces/scraper.interface';
import { SanityCheckConfig } from '../../src/core/interfaces/validator.interface';
import axios from 'axios';

// Mock axios to avoid real HTTP calls
jest.mock('axios', () => {
  const mockAxios = {
    create: jest.fn(() => mockAxios),
    get: jest.fn(),
    defaults: { headers: { common: {} } },
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
  };
  return {
    __esModule: true,
    default: mockAxios,
    ...mockAxios,
    isAxiosError: jest.fn(() => false),
  };
});

// Mock axios-cookiejar-support
jest.mock('axios-cookiejar-support', () => ({
  wrapper: (instance: unknown) => instance,
}));

interface TestProduct {
  name: string;
  price: number;
}

class MockParser implements IParser<TestProduct> {
  private readonly mockData: TestProduct[];

  constructor(data: TestProduct[]) {
    this.mockData = data;
  }

  supports(_contentType: string): boolean {
    return true;
  }

  async parse(_raw: string | Buffer, _options?: ParseOptions): Promise<TestProduct[]> {
    return this.mockData;
  }
}

class MockStorage implements IStorage<TestProduct> {
  public savedData: TestProduct[] = [];
  public saveCallCount = 0;

  async save(data: TestProduct[], options: StorageOptions): Promise<StorageResult> {
    this.savedData = data;
    this.saveCallCount++;
    return {
      path: `${options.outputPath}/${options.filename}.json`,
      rowsWritten: data.length,
      bytesWritten: JSON.stringify(data).length,
      duration: 5,
    };
  }

  async load(_options: StorageOptions): Promise<TestProduct[]> {
    return this.savedData;
  }

  async exists(_options: StorageOptions): Promise<boolean> {
    return this.savedData.length > 0;
  }
}

describe('ScrapePipeline (Integration)', () => {
  const mockProducts: TestProduct[] = [
    { name: 'Widget Pro', price: 29.99 },
    { name: 'Gadget Max', price: 49.99 },
    { name: 'Tool Plus', price: 15.99 },
  ];

  const scraperConfig: IScraperConfig = {
    baseUrl: 'https://mock-store.example.com/products',
    maxRetries: 2,
    retryDelayMs: 100,
    timeoutMs: 5000,
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
  };

  beforeEach(() => {
    const mockedAxios = axios as jest.Mocked<typeof axios>;
    (mockedAxios.create as jest.Mock).mockReturnValue({
      get: jest.fn().mockResolvedValue({
        data: '<html><body><div class="product">Mock</div></body></html>',
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
      defaults: { headers: { common: {} } },
      interceptors: {
        request: { use: jest.fn() },
        response: { use: jest.fn() },
      },
    });
  });

  it('should run full pipeline: fetch -> parse -> validate -> store', async () => {
    const parser = new MockParser(mockProducts);
    const storage = new MockStorage();
    const validator = new SanityChecker<TestProduct>();

    const validatorConfig: SanityCheckConfig = {
      expectedRowCount: 3,
      rowCountTolerance: 0.5,
      fieldRules: [
        { field: 'name', type: 'string', required: true },
        { field: 'price', type: 'number', required: true },
      ],
      detectDuplicates: true,
    };

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
      validator,
      validatorConfig,
      storage,
      storageOptions: {
        outputPath: '/tmp/test-output',
        filename: 'products',
      },
    };

    const pipeline = new ScrapePipeline(config);
    const stageEvents: string[] = [];

    pipeline.on('stage', (stage: string) => {
      stageEvents.push(stage);
    });

    const result = await pipeline.run();

    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(3);
    expect(result.data[0].name).toBe('Widget Pro');
    expect(result.validation?.valid).toBe(true);
    expect(result.storage?.rowsWritten).toBe(3);
    expect(result.meta.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.meta.correlationId).toBeDefined();

    // Verify all stages ran
    expect(stageEvents).toContain('configure');
    expect(stageEvents).toContain('connect');
    expect(stageEvents).toContain('fetch');
    expect(stageEvents).toContain('parse');
    expect(stageEvents).toContain('validate');
    expect(stageEvents).toContain('store');
    expect(stageEvents).toContain('report');

    // Verify storage was called
    expect(storage.saveCallCount).toBe(1);
    expect(storage.savedData).toEqual(mockProducts);
  });

  it('should apply transform stage', async () => {
    const parser = new MockParser(mockProducts);
    const storage = new MockStorage();

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
      storage,
      storageOptions: {
        outputPath: '/tmp/test-output',
        filename: 'transformed',
      },
      transform: (data) => data.filter((p) => p.price > 20),
    };

    const pipeline = new ScrapePipeline(config);
    const result = await pipeline.run();

    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(2); // Only Widget Pro and Gadget Max
    expect(result.data.every((p) => p.price > 20)).toBe(true);
  });

  it('should emit complete event on success', async () => {
    const parser = new MockParser(mockProducts);

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
    };

    const pipeline = new ScrapePipeline(config);
    const completeSpy = jest.fn();
    pipeline.on('complete', completeSpy);

    await pipeline.run();

    expect(completeSpy).toHaveBeenCalledTimes(1);
    expect(completeSpy).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    );
  });

  it('should run without optional stages', async () => {
    const parser = new MockParser(mockProducts);

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
      // No validator, no storage, no transform
    };

    const pipeline = new ScrapePipeline(config);
    const result = await pipeline.run();

    expect(result.success).toBe(true);
    expect(result.data).toHaveLength(3);
    expect(result.validation).toBeUndefined();
    expect(result.storage).toBeUndefined();
  });

  it('should include stage timing in meta', async () => {
    const parser = new MockParser(mockProducts);

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
    };

    const pipeline = new ScrapePipeline(config);
    const result = await pipeline.run();

    expect(result.meta.stages.length).toBeGreaterThan(0);
    for (const stage of result.meta.stages) {
      expect(stage.stage).toBeDefined();
      expect(stage.durationMs).toBeGreaterThanOrEqual(0);
      expect(stage.status).toBe('ok');
    }
  });

  it('should handle validation failures gracefully', async () => {
    const parser = new MockParser([
      { name: '', price: -1 }, // Invalid data
    ]);

    const validator = new SanityChecker<TestProduct>();
    const validatorConfig: SanityCheckConfig = {
      fieldRules: [
        { field: 'name', type: 'string', required: true },
        { field: 'price', type: 'number', required: true, custom: (v) => (v as number) > 0 },
      ],
    };

    const config: PipelineConfig<TestProduct> = {
      scraperConfig,
      parser,
      parseOptions: { selector: '.product' },
      validator,
      validatorConfig,
    };

    const pipeline = new ScrapePipeline(config);
    const result = await pipeline.run();

    // Pipeline succeeds even with validation errors (they're reported, not thrown)
    expect(result.success).toBe(true);
    expect(result.validation?.valid).toBe(false);
    expect(result.validation?.errors.length).toBeGreaterThan(0);
  });
});
