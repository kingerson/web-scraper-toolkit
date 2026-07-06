import * as cheerio from 'cheerio';
import { IParser, ParseOptions } from '../../core/interfaces/parser.interface';
import { ParseError } from '../../core/errors/scraper-errors';

export class CheerioParser<T> implements IParser<T> {
  supports(contentType: string): boolean {
    return contentType.includes('html') || contentType.includes('xml');
  }

  async parse(raw: string | Buffer, options: ParseOptions = {}): Promise<T[]> {
    const html = typeof raw === 'string' ? raw : raw.toString('utf-8');
    const $ = cheerio.load(html);
    const selector = options.selector;

    if (!selector) {
      throw new ParseError('CSS selector is required for HTML parsing', undefined, {
        contentLength: html.length,
      });
    }

    const elements = $(selector);
    if (elements.length === 0) {
      throw new ParseError(`No elements found matching selector: ${selector}`, selector, {
        contentLength: html.length,
      });
    }

    const results: T[] = [];

    elements.each((_index, element) => {
      const el = $(element);
      const attribs = (element as unknown as { attribs?: Record<string, string> }).attribs || {};
      const rawItem = {
        text: el.text().trim(),
        html: el.html(),
        attributes: attribs,
        children: el.children().toArray().map((child) => {
          const childEl = child as unknown as { tagName?: string; attribs?: Record<string, string> };
          return {
            tag: childEl.tagName ?? '',
            text: $(child).text().trim(),
            attributes: childEl.attribs || {},
          };
        }),
      };

      const transformed = options.transform ? options.transform(rawItem) : rawItem;

      if (options.filter && !options.filter(transformed)) {
        return;
      }

      results.push(transformed as T);
    });

    return results;
  }
}
