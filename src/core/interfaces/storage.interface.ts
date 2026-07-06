export interface StorageOptions {
  /** Directory path for file-based storage */
  outputPath: string;
  /** Filename without extension */
  filename: string;
  /** Whether to append to existing file */
  append?: boolean;
}

export interface StorageResult {
  path: string;
  rowsWritten: number;
  bytesWritten: number;
  duration: number;
}

export interface IStorage<T> {
  save(data: T[], options: StorageOptions): Promise<StorageResult>;
  load(options: StorageOptions): Promise<T[]>;
  exists(options: StorageOptions): Promise<boolean>;
}
