import { SanityChecker } from '../../src/application/validators/sanity-checker';
import { SanityCheckConfig } from '../../src/core/interfaces/validator.interface';

interface TestRow {
  name: string;
  price: number;
  url: string;
  email?: string;
  date?: string;
}

describe('SanityChecker', () => {
  let checker: SanityChecker<TestRow>;

  beforeEach(() => {
    checker = new SanityChecker<TestRow>();
  });

  describe('row count validation', () => {
    const config: SanityCheckConfig = {
      expectedRowCount: 100,
      rowCountTolerance: 0.1,
      fieldRules: [],
    };

    it('should pass when row count is within tolerance', async () => {
      const data = Array.from({ length: 95 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10 + i,
        url: `https://example.com/${i}`,
      }));

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(true);
    });

    it('should fail when row count exceeds tolerance', async () => {
      const data = Array.from({ length: 50 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10 + i,
        url: `https://example.com/${i}`,
      }));

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === '_rowCount')).toBe(true);
    });

    it('should fail when data is empty', async () => {
      const result = await checker.validate([], config);
      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('got 0');
    });
  });

  describe('field type validation', () => {
    const config: SanityCheckConfig = {
      fieldRules: [
        { field: 'name', type: 'string', required: true },
        { field: 'price', type: 'number', required: true },
        { field: 'url', type: 'url', required: true },
      ],
    };

    it('should pass with valid data', async () => {
      const data: TestRow[] = [
        { name: 'Widget', price: 9.99, url: 'https://example.com/widget' },
        { name: 'Gadget', price: 19.99, url: 'https://example.com/gadget' },
      ];

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should detect invalid URL format', async () => {
      const data: TestRow[] = [
        { name: 'Widget', price: 9.99, url: 'not-a-url' },
      ];

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'url')).toBe(true);
    });

    it('should detect missing required fields', async () => {
      const data = [
        { name: '', price: 9.99, url: 'https://example.com/widget' },
      ];

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.field === 'name' && e.message.includes('empty'))).toBe(true);
    });
  });

  describe('null ratio detection', () => {
    it('should error when null ratio exceeds threshold', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [
          { field: 'email', type: 'email', required: false, maxNullRatio: 0.3 },
        ],
      };

      const data = Array.from({ length: 10 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10,
        url: `https://example.com/${i}`,
        email: i < 3 ? `user${i}@example.com` : undefined,
      }));

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('Null ratio'))).toBe(true);
    });

    it('should warn when null ratio approaches threshold', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [
          { field: 'email', type: 'email', required: false, maxNullRatio: 0.5 },
        ],
      };

      const data = Array.from({ length: 10 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10,
        url: `https://example.com/${i}`,
        email: i < 6 ? `user${i}@example.com` : undefined,
      }));

      const result = await checker.validate(data, config);
      expect(result.warnings.some((w) => w.message.includes('approaching threshold'))).toBe(true);
    });
  });

  describe('duplicate detection', () => {
    it('should detect full-row duplicates', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [],
        detectDuplicates: true,
      };

      const row = { name: 'Widget', price: 9.99, url: 'https://example.com/widget' };
      const data = [row, row, row, { name: 'Gadget', price: 19.99, url: 'https://example.com/gadget' }];

      const result = await checker.validate(data, config);
      expect(result.errors.some((e) => e.field === '_duplicates') ||
        result.warnings.some((w) => w.field === '_duplicates')).toBe(true);
    });

    it('should detect composite key duplicates', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [],
        detectDuplicates: true,
        duplicateKeyFields: ['name', 'url'],
      };

      const data: TestRow[] = [
        { name: 'Widget', price: 9.99, url: 'https://example.com/widget' },
        { name: 'Widget', price: 12.99, url: 'https://example.com/widget' },
        { name: 'Gadget', price: 19.99, url: 'https://example.com/gadget' },
      ];

      const result = await checker.validate(data, config);
      expect(result.warnings.some((w) => w.field === '_duplicates')).toBe(true);
    });

    it('should pass when no duplicates exist', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [],
        detectDuplicates: true,
      };

      const data: TestRow[] = [
        { name: 'Widget', price: 9.99, url: 'https://example.com/widget' },
        { name: 'Gadget', price: 19.99, url: 'https://example.com/gadget' },
      ];

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(true);
    });
  });

  describe('custom validation', () => {
    it('should apply custom validator function', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [
          {
            field: 'price',
            type: 'number',
            required: true,
            custom: (value) => (value as number) > 0,
          },
        ],
      };

      const data: TestRow[] = [
        { name: 'Widget', price: -5, url: 'https://example.com/widget' },
      ];

      const result = await checker.validate(data, config);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.message.includes('custom validation'))).toBe(true);
    });
  });

  describe('historical comparison', () => {
    it('should detect significant row count changes', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [
          { field: 'name', type: 'string', required: true },
        ],
      };

      const previous = Array.from({ length: 100 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10 + i,
        url: `https://example.com/${i}`,
      }));

      const current = Array.from({ length: 30 }, (_, i) => ({
        name: `Product ${i}`,
        price: 10 + i,
        url: `https://example.com/${i}`,
      }));

      const result = await checker.compareWithPrevious(current, previous, config);
      expect(
        result.errors.some((e) => e.message.includes('Row count changed')) ||
        result.warnings.some((w) => w.message.includes('Row count changed'))
      ).toBe(true);
    });

    it('should detect missing fields vs previous run', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [],
      };

      const previous = [{ name: 'Widget', price: 9.99, url: 'https://example.com', email: 'a@b.com' }];
      const current = [{ name: 'Widget', price: 9.99, url: 'https://example.com' }] as Array<Record<string, unknown>>;

      const result = await checker.compareWithPrevious(
        current as TestRow[],
        previous as TestRow[],
        config,
      );
      expect(result.warnings.some((w) => w.message.includes('missing in current'))).toBe(true);
    });
  });

  describe('stats computation', () => {
    it('should compute correct validation stats', async () => {
      const config: SanityCheckConfig = {
        fieldRules: [
          { field: 'name', type: 'string', required: true },
          { field: 'price', type: 'number', required: true },
        ],
      };

      const data: TestRow[] = [
        { name: 'Widget', price: 9.99, url: 'https://example.com/1' },
        { name: '', price: 19.99, url: 'https://example.com/2' },
        { name: 'Gadget', price: 29.99, url: 'https://example.com/3' },
      ];

      const result = await checker.validate(data, config);
      expect(result.stats.totalRows).toBe(3);
      expect(result.stats.invalidRows).toBeGreaterThan(0);
      expect(result.stats.checksDuration).toBeGreaterThanOrEqual(0);
    });
  });
});
