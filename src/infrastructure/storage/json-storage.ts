import * as fs from 'fs/promises';
import * as path from 'path';
import { IStorage, StorageOptions, StorageResult } from '../../core/interfaces/storage.interface';
import { StorageError } from '../../core/errors/scraper-errors';
import logger from '../logging/logger';

export class JsonStorage<T> implements IStorage<T> {
  async save(data: T[], options: StorageOptions): Promise<StorageResult> {
    const start = Date.now();
    const filePath = this.buildPath(options);

    try {
      await fs.mkdir(options.outputPath, { recursive: true });

      let content: T[];

      if (options.append && (await this.fileExists(filePath))) {
        const existing = await this.readFile(filePath);
        content = [...existing, ...data];
      } else {
        content = data;
      }

      const json = JSON.stringify(content, null, 2);
      await fs.writeFile(filePath, json, 'utf-8');

      const result: StorageResult = {
        path: filePath,
        rowsWritten: data.length,
        bytesWritten: Buffer.byteLength(json),
        duration: Date.now() - start,
      };

      logger.info('Data saved to JSON', {
        path: filePath,
        rows: result.rowsWritten,
        bytes: result.bytesWritten,
      });

      return result;
    } catch (error) {
      throw new StorageError(
        `Failed to save JSON: ${(error as Error).message}`,
        filePath,
      );
    }
  }

  async load(options: StorageOptions): Promise<T[]> {
    const filePath = this.buildPath(options);
    return this.readFile(filePath);
  }

  async exists(options: StorageOptions): Promise<boolean> {
    return this.fileExists(this.buildPath(options));
  }

  private buildPath(options: StorageOptions): string {
    return path.join(options.outputPath, `${options.filename}.json`);
  }

  private async readFile(filePath: string): Promise<T[]> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      return JSON.parse(content) as T[];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw new StorageError(
        `Failed to read JSON: ${(error as Error).message}`,
        filePath,
      );
    }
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
