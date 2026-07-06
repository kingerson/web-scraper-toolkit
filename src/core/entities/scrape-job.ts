import { v4 as uuidv4 } from 'uuid';

export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'aborted';

export interface JobTiming {
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  totalDurationMs?: number;
}

export interface JobMetrics {
  pagesScraped: number;
  itemsCollected: number;
  bytesDownloaded: number;
  requestCount: number;
  errorCount: number;
  retryCount: number;
}

export class ScrapeJob {
  public readonly id: string;
  public status: JobStatus;
  public readonly timing: JobTiming;
  public readonly metrics: JobMetrics;
  public retries: number;
  public readonly maxRetries: number;
  public lastError?: Error;

  constructor(
    public readonly url: string,
    maxRetries: number = 3,
  ) {
    this.id = uuidv4();
    this.status = 'pending';
    this.retries = 0;
    this.maxRetries = maxRetries;
    this.timing = {
      createdAt: new Date(),
    };
    this.metrics = {
      pagesScraped: 0,
      itemsCollected: 0,
      bytesDownloaded: 0,
      requestCount: 0,
      errorCount: 0,
      retryCount: 0,
    };
  }

  start(): void {
    this.status = 'running';
    this.timing.startedAt = new Date();
  }

  complete(itemsCollected: number): void {
    this.status = 'completed';
    this.timing.completedAt = new Date();
    this.metrics.itemsCollected = itemsCollected;
    if (this.timing.startedAt) {
      this.timing.totalDurationMs =
        this.timing.completedAt.getTime() - this.timing.startedAt.getTime();
    }
  }

  fail(error: Error): void {
    this.status = 'failed';
    this.lastError = error;
    this.metrics.errorCount++;
    this.timing.completedAt = new Date();
    if (this.timing.startedAt) {
      this.timing.totalDurationMs =
        this.timing.completedAt.getTime() - this.timing.startedAt.getTime();
    }
  }

  abort(): void {
    this.status = 'aborted';
    this.timing.completedAt = new Date();
    if (this.timing.startedAt) {
      this.timing.totalDurationMs =
        this.timing.completedAt.getTime() - this.timing.startedAt.getTime();
    }
  }

  canRetry(): boolean {
    return this.retries < this.maxRetries;
  }

  recordRetry(): void {
    this.retries++;
    this.metrics.retryCount++;
  }

  incrementPages(): void {
    this.metrics.pagesScraped++;
  }

  addBytes(bytes: number): void {
    this.metrics.bytesDownloaded += bytes;
  }

  incrementRequests(): void {
    this.metrics.requestCount++;
  }
}
