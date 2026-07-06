import { ValidationResult } from './scraper.interface';

export interface FieldRule {
  field: string;
  type: 'string' | 'number' | 'date' | 'url' | 'email' | 'boolean';
  required: boolean;
  /** Maximum allowed null ratio (0.0 - 1.0) */
  maxNullRatio?: number;
  /** Custom validation function */
  custom?: (value: unknown) => boolean;
}

export interface SanityCheckConfig {
  /** Expected row count — pass means within tolerance */
  expectedRowCount?: number;
  /** Tolerance percentage for row count (default 10%) */
  rowCountTolerance?: number;
  /** Field-level validation rules */
  fieldRules: FieldRule[];
  /** Enable duplicate detection */
  detectDuplicates?: boolean;
  /** Fields to use as composite key for duplicate detection */
  duplicateKeyFields?: string[];
  /** Path to previous run data for historical comparison */
  previousRunPath?: string;
  /** Number of random rows to spot-check */
  sampleSize?: number;
}

export interface IDataValidator<T> {
  validate(data: T[], config: SanityCheckConfig): Promise<ValidationResult>;
  compareWithPrevious(
    current: T[],
    previous: T[],
    config: SanityCheckConfig,
  ): Promise<ValidationResult>;
}
