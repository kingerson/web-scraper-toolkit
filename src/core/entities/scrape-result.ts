export interface ScrapeMeta {
  url: string;
  timestamp: Date;
  durationMs: number;
  statusCode: number;
  retries: number;
  correlationId: string;
  pageCount?: number;
  proxy?: string;
}

export interface ScrapedData<T> {
  data: T[];
  meta: ScrapeMeta;
  raw?: string;
}

export function createScrapedData<T>(params: {
  data: T[];
  url: string;
  durationMs: number;
  statusCode: number;
  retries: number;
  correlationId: string;
  pageCount?: number;
  proxy?: string;
  raw?: string;
}): ScrapedData<T> {
  return {
    data: params.data,
    meta: {
      url: params.url,
      timestamp: new Date(),
      durationMs: params.durationMs,
      statusCode: params.statusCode,
      retries: params.retries,
      correlationId: params.correlationId,
      pageCount: params.pageCount,
      proxy: params.proxy,
    },
    raw: params.raw,
  };
}
