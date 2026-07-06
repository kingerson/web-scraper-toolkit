import { IParser, ParseOptions } from '../../core/interfaces/parser.interface';
import { ParseError } from '../../core/errors/scraper-errors';

export class JsonParser<T> implements IParser<T> {
  supports(contentType: string): boolean {
    return contentType.includes('json');
  }

  async parse(raw: string | Buffer, options: ParseOptions = {}): Promise<T[]> {
    const text = typeof raw === 'string' ? raw : raw.toString('utf-8');

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new ParseError(
        `Invalid JSON: ${(error as Error).message}`,
        undefined,
        { contentLength: text.length },
      );
    }

    let items: unknown[];

    if (options.selector) {
      // Navigate into the JSON using dot-notation path (e.g., "data.products")
      items = this.navigatePath(parsed, options.selector);
    } else if (Array.isArray(parsed)) {
      items = parsed;
    } else {
      items = [parsed];
    }

    let results: unknown[] = items;

    if (options.transform) {
      results = results.map(options.transform);
    }

    if (options.filter) {
      results = results.filter(options.filter);
    }

    return results as T[];
  }

  private navigatePath(obj: unknown, path: string): unknown[] {
    const parts = path.split('.');
    let current: unknown = obj;

    for (const part of parts) {
      if (current === null || current === undefined) {
        throw new ParseError(
          `Path "${path}" not found in JSON — failed at "${part}"`,
          path,
        );
      }
      if (typeof current === 'object' && current !== null && part in current) {
        current = (current as Record<string, unknown>)[part];
      } else {
        throw new ParseError(
          `Path "${path}" not found in JSON — key "${part}" missing`,
          path,
        );
      }
    }

    if (Array.isArray(current)) {
      return current;
    }

    return [current];
  }
}
