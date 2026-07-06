export interface ParseOptions {
  /** CSS selector or JSONPath for the root collection */
  selector?: string;
  /** Transform raw element into target shape */
  transform?: (raw: unknown) => unknown;
  /** Skip elements that don't match a predicate */
  filter?: (item: unknown) => boolean;
}

export interface IParser<T> {
  parse(raw: string | Buffer, options?: ParseOptions): Promise<T[]>;
  supports(contentType: string): boolean;
}
