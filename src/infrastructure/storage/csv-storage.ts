import * as fs from 'fs/promises';
import * as path from 'path';
import { IStorage, StorageOptions, StorageResult } from '../../core/interfaces/storage.interface';
import { StorageError } from '../../core/errors/scraper-errors';
import logger from '../logging/logger';

export class CsvStorage<T extends Record<string, unknown>> implements IStorage<T> {
  async save(data: T[], options: StorageOptions): Promise<StorageResult> {
    const start = Date.now();
    const filePath = this.buildPath(options);

    try {
      await fs.mkdir(options.outputPath, { recursive: true });

      if (data.length === 0) {
        await fs.writeFile(filePath, '', 'utf-8');
        return { path: filePath, rowsWritten: 0, bytesWritten: 0, duration: Date.now() - start };
      }

      const headers = this.extractHeaders(data);
      const lines: string[] = [];

      if (!options.append || !(await this.fileExists(filePath))) {
        lines.push(headers.map((h) => this.escapeField(h)).join(','));
      }

      for (const row of data) {
        const values = headers.map((header) => {
          const value = row[header];
          return this.escapeField(this.formatValue(value));
        });
        lines.push(values.join(','));
      }

      const csv = lines.join('\n') + '\n';

      if (options.append && (await this.fileExists(filePath))) {
        await fs.appendFile(filePath, csv, 'utf-8');
      } else {
        await fs.writeFile(filePath, csv, 'utf-8');
      }

      const result: StorageResult = {
        path: filePath,
        rowsWritten: data.length,
        bytesWritten: Buffer.byteLength(csv),
        duration: Date.now() - start,
      };

      logger.info('Data saved to CSV', {
        path: filePath,
        rows: result.rowsWritten,
        bytes: result.bytesWritten,
      });

      return result;
    } catch (error) {
      if (error instanceof StorageError) throw error;
      throw new StorageError(
        `Failed to save CSV: ${(error as Error).message}`,
        filePath,
      );
    }
  }

  async load(options: StorageOptions): Promise<T[]> {
    const filePath = this.buildPath(options);

    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const lines = content.trim().split('\n');

      if (lines.length <= 1) return [];

      const headers = this.parseCsvLine(lines[0]);
      const results: T[] = [];

      for (let i = 1; i < lines.length; i++) {
        const values = this.parseCsvLine(lines[i]);
        const row: Record<string, unknown> = {};

        for (let j = 0; j < headers.length; j++) {
          row[headers[j]] = values[j] ?? '';
        }

        results.push(row as T);
      }

      return results;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw new StorageError(
        `Failed to read CSV: ${(error as Error).message}`,
        filePath,
      );
    }
  }

  async exists(options: StorageOptions): Promise<boolean> {
    return this.fileExists(this.buildPath(options));
  }

  private buildPath(options: StorageOptions): string {
    return path.join(options.outputPath, `${options.filename}.csv`);
  }

  private extractHeaders(data: T[]): string[] {
    const headerSet = new Set<string>();
    for (const row of data) {
      for (const key of Object.keys(row)) {
        headerSet.add(key);
      }
    }
    return Array.from(headerSet);
  }

  private escapeField(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  private formatValue(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  private parseCsvLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];

      if (inQuotes) {
        if (char === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          current += char;
        }
      } else {
        if (char === '"') {
          inQuotes = true;
        } else if (char === ',') {
          result.push(current);
          current = '';
        } else {
          current += char;
        }
      }
    }

    result.push(current);
    return result;
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }
}
