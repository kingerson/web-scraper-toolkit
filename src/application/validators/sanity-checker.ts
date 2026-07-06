import {
  ValidationResult,
  ValidationIssue as VError,
  ValidationWarning,
  ValidationStats,
} from '../../core/interfaces/scraper.interface';
import { IDataValidator, SanityCheckConfig, FieldRule } from '../../core/interfaces/validator.interface';
import logger from '../../infrastructure/logging/logger';

type Indexable = Record<string, unknown>;

export class SanityChecker<T extends object> implements IDataValidator<T> {
  /** Cast T to indexable for dynamic field access. */
  private asRecord(row: T): Indexable {
    return row as unknown as Indexable;
  }

  async validate(data: T[], config: SanityCheckConfig): Promise<ValidationResult> {
    const start = Date.now();
    const errors: VError[] = [];
    const warnings: ValidationWarning[] = [];

    // 1. Row count validation
    this.checkRowCount(data, config, errors, warnings);

    // 2. Field-level validation
    this.checkFields(data, config.fieldRules, errors, warnings);

    // 3. Null/empty detection
    this.checkNullRatios(data, config.fieldRules, errors, warnings);

    // 4. Duplicate detection
    if (config.detectDuplicates) {
      this.checkDuplicates(data, config.duplicateKeyFields ?? [], errors, warnings);
    }

    // 5. Sample verification
    if (config.sampleSize && config.sampleSize > 0) {
      this.spotCheckSample(data, config, errors, warnings);
    }

    const stats = this.computeStats(data, errors, Date.now() - start);

    const result: ValidationResult = {
      valid: errors.length === 0,
      errors,
      warnings,
      stats,
    };

    logger.info('Sanity check completed', {
      valid: result.valid,
      errorCount: errors.length,
      warningCount: warnings.length,
      totalRows: data.length,
      durationMs: stats.checksDuration,
    });

    return result;
  }

  async compareWithPrevious(
    current: T[],
    previous: T[],
    config: SanityCheckConfig,
  ): Promise<ValidationResult> {
    const start = Date.now();
    const errors: VError[] = [];
    const warnings: ValidationWarning[] = [];

    // Run standard validation
    const baseResult = await this.validate(current, config);
    errors.push(...baseResult.errors);
    warnings.push(...baseResult.warnings);

    // Historical comparison: row count change
    const countDelta = current.length - previous.length;
    const countChangePercent = previous.length > 0
      ? Math.abs(countDelta / previous.length) * 100
      : 0;

    if (countChangePercent > 50) {
      errors.push({
        field: '_rowCount',
        message: `Row count changed by ${countChangePercent.toFixed(1)}% (${previous.length} -> ${current.length})`,
        severity: 'error',
      });
    } else if (countChangePercent > 20) {
      warnings.push({
        field: '_rowCount',
        message: `Row count changed by ${countChangePercent.toFixed(1)}% (${previous.length} -> ${current.length})`,
        severity: 'warning',
      });
    }

    // Historical comparison: field presence
    if (previous.length > 0 && current.length > 0) {
      const prevKeys = new Set(Object.keys(previous[0]));
      const currKeys = new Set(Object.keys(current[0]));

      for (const key of prevKeys) {
        if (!currKeys.has(key)) {
          warnings.push({
            field: key,
            message: `Field "${key}" present in previous run but missing in current`,
            severity: 'warning',
          });
        }
      }

      for (const key of currKeys) {
        if (!prevKeys.has(key)) {
          warnings.push({
            field: key,
            message: `New field "${key}" not present in previous run`,
            severity: 'warning',
          });
        }
      }
    }

    // Historical comparison: null ratio changes per field
    for (const rule of config.fieldRules) {
      const prevNullRatio = this.computeNullRatio(previous, rule.field);
      const currNullRatio = this.computeNullRatio(current, rule.field);
      const ratioDelta = Math.abs(currNullRatio - prevNullRatio);

      if (ratioDelta > 0.3) {
        warnings.push({
          field: rule.field,
          message: `Null ratio for "${rule.field}" changed from ${(prevNullRatio * 100).toFixed(1)}% to ${(currNullRatio * 100).toFixed(1)}%`,
          severity: 'warning',
        });
      }
    }

    const stats = this.computeStats(current, errors, Date.now() - start);

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      stats,
    };
  }

  private checkRowCount(
    data: T[],
    config: SanityCheckConfig,
    errors: VError[],
    warnings: ValidationWarning[],
  ): void {
    if (config.expectedRowCount === undefined) return;

    const tolerance = config.rowCountTolerance ?? 0.1;
    const expected = config.expectedRowCount;
    const actual = data.length;
    const deviation = Math.abs(actual - expected) / expected;

    if (actual === 0) {
      errors.push({
        field: '_rowCount',
        message: `Expected ~${expected} rows but got 0`,
        severity: 'error',
      });
    } else if (deviation > tolerance) {
      errors.push({
        field: '_rowCount',
        message: `Row count ${actual} deviates ${(deviation * 100).toFixed(1)}% from expected ${expected} (tolerance: ${(tolerance * 100).toFixed(1)}%)`,
        severity: 'error',
      });
    } else if (deviation > tolerance * 0.5) {
      warnings.push({
        field: '_rowCount',
        message: `Row count ${actual} is within tolerance but trending away from expected ${expected}`,
        severity: 'warning',
      });
    }
  }

  private checkFields(
    data: T[],
    rules: FieldRule[],
    errors: VError[],
    _warnings: ValidationWarning[],
  ): void {
    for (let rowIdx = 0; rowIdx < data.length; rowIdx++) {
      const row = this.asRecord(data[rowIdx]);

      for (const rule of rules) {
        const value = row[rule.field];

        if (rule.required && (value === null || value === undefined || value === '')) {
          errors.push({
            field: rule.field,
            message: `Required field "${rule.field}" is empty`,
            severity: 'error',
            row: rowIdx,
          });
          continue;
        }

        if (value === null || value === undefined || value === '') continue;

        if (!this.checkType(value, rule.type)) {
          errors.push({
            field: rule.field,
            message: `Field "${rule.field}" has invalid type: expected ${rule.type}, got ${typeof value}`,
            severity: 'error',
            row: rowIdx,
          });
        }

        if (rule.custom && !rule.custom(value)) {
          errors.push({
            field: rule.field,
            message: `Field "${rule.field}" failed custom validation`,
            severity: 'error',
            row: rowIdx,
          });
        }
      }
    }
  }

  private checkNullRatios(
    data: T[],
    rules: FieldRule[],
    errors: VError[],
    warnings: ValidationWarning[],
  ): void {
    for (const rule of rules) {
      const maxRatio = rule.maxNullRatio ?? (rule.required ? 0 : 1);
      const nullRatio = this.computeNullRatio(data, rule.field);

      if (nullRatio > maxRatio) {
        errors.push({
          field: rule.field,
          message: `Null ratio for "${rule.field}" is ${(nullRatio * 100).toFixed(1)}% (max: ${(maxRatio * 100).toFixed(1)}%)`,
          severity: 'error',
        });
      } else if (nullRatio > maxRatio * 0.8 && nullRatio > 0) {
        warnings.push({
          field: rule.field,
          message: `Null ratio for "${rule.field}" approaching threshold: ${(nullRatio * 100).toFixed(1)}% (max: ${(maxRatio * 100).toFixed(1)}%)`,
          severity: 'warning',
        });
      }
    }
  }

  private checkDuplicates(
    data: T[],
    keyFields: string[],
    errors: VError[],
    warnings: ValidationWarning[],
  ): void {
    if (keyFields.length === 0) {
      // Use JSON stringification for full-row dedup
      const seen = new Set<string>();
      let duplicateCount = 0;

      for (let i = 0; i < data.length; i++) {
        const key = JSON.stringify(data[i]);
        if (seen.has(key)) {
          duplicateCount++;
        }
        seen.add(key);
      }

      if (duplicateCount > 0) {
        const ratio = duplicateCount / data.length;
        if (ratio > 0.1) {
          errors.push({
            field: '_duplicates',
            message: `Found ${duplicateCount} duplicate rows (${(ratio * 100).toFixed(1)}%)`,
            severity: 'error',
          });
        } else {
          warnings.push({
            field: '_duplicates',
            message: `Found ${duplicateCount} duplicate rows (${(ratio * 100).toFixed(1)}%)`,
            severity: 'warning',
          });
        }
      }

      return;
    }

    // Composite key dedup
    const seen = new Map<string, number>();
    let duplicateCount = 0;

    for (let i = 0; i < data.length; i++) {
      const key = keyFields.map((f) => String(this.asRecord(data[i])[f] ?? '')).join('|');
      const prev = seen.get(key);

      if (prev !== undefined) {
        duplicateCount++;
        if (duplicateCount <= 5) {
          warnings.push({
            field: '_duplicates',
            message: `Duplicate key at rows ${prev} and ${i}: ${key}`,
            severity: 'warning',
            row: i,
          });
        }
      }
      seen.set(key, i);
    }

    if (duplicateCount > 0) {
      const ratio = duplicateCount / data.length;
      const entry = {
        field: '_duplicates',
        message: `Total: ${duplicateCount} duplicate rows by key [${keyFields.join(', ')}] (${(ratio * 100).toFixed(1)}%)`,
      };

      if (ratio > 0.1) {
        errors.push({ ...entry, severity: 'error' as const });
      } else {
        warnings.push({ ...entry, severity: 'warning' as const });
      }
    }
  }

  private spotCheckSample(
    data: T[],
    config: SanityCheckConfig,
    errors: VError[],
    _warnings: ValidationWarning[],
  ): void {
    const sampleSize = Math.min(config.sampleSize ?? 5, data.length);
    const indices = this.getRandomIndices(data.length, sampleSize);

    for (const idx of indices) {
      const row = this.asRecord(data[idx]);

      for (const rule of config.fieldRules) {
        if (!rule.required) continue;
        const value = row[rule.field];

        if (value === null || value === undefined || value === '') {
          errors.push({
            field: rule.field,
            message: `Spot check: required field "${rule.field}" empty at sampled row ${idx}`,
            severity: 'error',
            row: idx,
          });
        }
      }
    }
  }

  private computeNullRatio(data: T[], field: string): number {
    if (data.length === 0) return 0;
    let nullCount = 0;
    for (const row of data) {
      const value = this.asRecord(row)[field];
      if (value === null || value === undefined || value === '') {
        nullCount++;
      }
    }
    return nullCount / data.length;
  }

  private checkType(value: unknown, expectedType: string): boolean {
    switch (expectedType) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return typeof value === 'number' && !isNaN(value);
      case 'boolean':
        return typeof value === 'boolean';
      case 'date':
        if (value instanceof Date) return !isNaN(value.getTime());
        if (typeof value === 'string') return !isNaN(Date.parse(value));
        return false;
      case 'url':
        if (typeof value !== 'string') return false;
        try {
          new URL(value);
          return true;
        } catch {
          return false;
        }
      case 'email':
        if (typeof value !== 'string') return false;
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      default:
        return true;
    }
  }

  private getRandomIndices(max: number, count: number): number[] {
    const indices = new Set<number>();
    while (indices.size < count && indices.size < max) {
      indices.add(Math.floor(Math.random() * max));
    }
    return Array.from(indices);
  }

  private computeStats(data: T[], errors: VError[], duration: number): ValidationStats {
    const invalidRows = new Set(errors.filter((e) => e.row !== undefined).map((e) => e.row));
    const nullFields = errors.filter((e) => e.message.includes('Null ratio')).length;
    const duplicates = errors
      .filter((e) => e.field === '_duplicates')
      .reduce((sum, e) => {
        const match = e.message.match(/(\d+) duplicate/);
        return sum + (match ? parseInt(match[1], 10) : 0);
      }, 0);

    return {
      totalRows: data.length,
      validRows: data.length - invalidRows.size,
      invalidRows: invalidRows.size,
      nullFields,
      duplicates,
      checksDuration: duration,
    };
  }
}
