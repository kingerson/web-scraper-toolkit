# Web Scraper Toolkit

![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue?logo=typescript)
![Node.js](https://img.shields.io/badge/Node.js-≥18-green?logo=node.js)
![Puppeteer](https://img.shields.io/badge/Puppeteer-22-orange?logo=google-chrome)
![License](https://img.shields.io/badge/License-MIT-yellow)

A production-ready web scraping toolkit built with TypeScript that applies Clean Architecture principles to data extraction. Designed for reliability in adversarial environments — handles anti-bot detection, rate limiting, proxy rotation, session management, and comprehensive data validation out of the box.

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     Application Layer                     │
│  ┌─────────────┐ ┌──────────────┐ ┌──────────────────┐  │
│  │  Scrapers   │ │  Validators  │ │    Pipeline       │  │
│  │  (use cases)│ │  (sanity)    │ │  (orchestration)  │  │
│  └──────┬──────┘ └──────┬───────┘ └────────┬─────────┘  │
├─────────┼────────────────┼──────────────────┼────────────┤
│         │          Core Layer (Domain)       │            │
│  ┌──────┴──────────────────┴────────────────┴──────────┐ │
│  │  Interfaces │ Entities │ Errors                      │ │
│  │  (IScraper, IParser, IStorage, IDataValidator)       │ │
│  └──────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────┤
│                   Infrastructure Layer                     │
│  ┌──────────┐ ┌──────────┐ ┌─────────┐ ┌─────────────┐  │
│  │ Browser  │ │   HTTP   │ │ Parsers │ │   Storage   │  │
│  │ (Pool,   │ │ (Client, │ │(Cheerio,│ │  (JSON,CSV) │  │
│  │ Stealth) │ │ RateLimit│ │  JSON)  │ │             │  │
│  └──────────┘ └──────────┘ └─────────┘ └─────────────┘  │
└──────────────────────────────────────────────────────────┘
```

The dependency rule is strict: outer layers depend on inner layers, never the reverse. The Core layer has zero external dependencies.

---

## Features

| Feature | Description |
|---------|-------------|
| **Browser Automation** | Puppeteer-based with pooled instances, stealth mode, and anti-detection measures |
| **Anti-Bot Evasion** | User-agent rotation, WebGL fingerprint masking, human-like mouse/scroll behavior |
| **HTTP Client** | Axios-based with cookie jar, session persistence, and automatic retry |
| **Rate Limiting** | Token bucket algorithm with per-domain isolation |
| **Retry Strategy** | Exponential backoff with full jitter and circuit breaker pattern |
| **Data Validation** | Row count checks, null detection, type validation, duplicate detection, historical comparison |
| **Proxy Rotation** | Health-checked proxy pool with automatic failover |
| **Structured Logging** | Winston-based with correlation IDs across the full request lifecycle |
| **Pipeline Orchestration** | Composable stages (fetch → parse → validate → transform → store) with event emission |
| **Multiple Export Formats** | JSON and CSV with append mode support |

---

## Quick Start

```bash
# Clone and install
git clone <repo-url> web-scraper-toolkit
cd web-scraper-toolkit
npm install

# Configure
cp .env.example .env
# Edit .env with your settings

# Build
npm run build

# Run
npm start

# Run in development
npm run dev
```

---

## Configuration

All configuration is environment-based with Zod validation. Copy `.env.example` to `.env`:

```env
NODE_ENV=production
LOG_LEVEL=info
BROWSER_HEADLESS=true
BROWSER_MAX_INSTANCES=3
RATE_LIMIT_MAX_REQUESTS=10
RATE_LIMIT_WINDOW_MS=60000
PROXY_ENABLED=false
PROXY_LIST=host1:port1,host2:port2
STORAGE_TYPE=json
STORAGE_PATH=./output
```

| Variable | Description | Default |
|----------|-------------|---------|
| `NODE_ENV` | Environment mode | `development` |
| `LOG_LEVEL` | Logging verbosity (error, warn, info, debug) | `info` |
| `BROWSER_HEADLESS` | Run browsers without UI | `true` |
| `BROWSER_MAX_INSTANCES` | Max concurrent browser instances | `3` |
| `RATE_LIMIT_MAX_REQUESTS` | Requests per window | `10` |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window in milliseconds | `60000` |
| `PROXY_ENABLED` | Enable proxy rotation | `false` |
| `PROXY_LIST` | Comma-separated proxy list (host:port) | — |
| `STORAGE_TYPE` | Output format (json, csv) | `json` |
| `STORAGE_PATH` | Output directory | `./output` |

---

## Architecture

### Why Clean Architecture for Scraping?

Web scraping projects tend to become unmaintainable spaghetti — tightly coupled selectors, retry logic mixed with parsing, storage interleaved with fetching. Clean Architecture solves this by enforcing separation:

- **Core** (domain): Pure interfaces and entities. No framework dependency. Defines *what* a scraper does without dictating *how*.
- **Application** (use cases): Orchestration logic — retry strategies, validation rules, pipeline composition. Depends only on Core.
- **Infrastructure** (adapters): Concrete implementations — Puppeteer, Cheerio, Axios, file system. Easily swappable.

This means you can swap Puppeteer for Playwright, switch from Cheerio to a custom parser, or replace file storage with a database — without touching business logic.

---

## Anti-Bot Strategies

### Fingerprint Evasion

- **WebDriver flag removal**: Patches `navigator.webdriver` to return `false`
- **User-Agent rotation**: Pool of realistic Chrome/Firefox agents across Windows, macOS, Linux
- **Plugin spoofing**: Overrides `navigator.plugins` with Chrome-standard entries
- **WebGL randomization**: Rotates `UNMASKED_RENDERER_WEBGL` across Intel/NVIDIA/AMD values
- **Language headers**: Varies `navigator.languages` per session
- **Chrome runtime**: Injects `window.chrome` object with standard properties

### Behavioral Evasion

- **Gaussian-distributed delays**: Random pauses centered on a mean with standard deviation (not uniform — avoids obvious patterns)
- **Bezier curve mouse movement**: Simulates human cursor paths with control points
- **Variable scroll behavior**: Scrolls in random increments with pauses
- **Viewport randomization**: Slight variation in resolution to avoid fingerprint consistency
- **Cookie consent automation**: Detects and clicks common consent banners
- **Honeypot detection**: Identifies hidden form fields that bots typically fill

---

## Sanity Checks

The `SanityChecker` is designed for production scraping where data quality is critical:

```typescript
const checker = new SanityChecker<Product>();
const result = await checker.validate(data, {
  expectedRowCount: 500,
  rowCountTolerance: 0.1,    // 10% tolerance
  fieldRules: [
    { field: 'name', type: 'string', required: true },
    { field: 'price', type: 'number', required: true, custom: (v) => v > 0 },
    { field: 'url', type: 'url', required: true },
    { field: 'email', type: 'email', required: false, maxNullRatio: 0.2 },
  ],
  detectDuplicates: true,
  duplicateKeyFields: ['name', 'url'],
  sampleSize: 10,
});
```

### Validation Checks

| Check | Description |
|-------|-------------|
| **Row Count** | Verifies data volume is within expected tolerance |
| **Required Fields** | Ensures critical fields are never null/empty |
| **Type Validation** | Validates string, number, date, URL, email formats |
| **Null Ratio** | Alerts when null percentage exceeds configured threshold |
| **Duplicates** | Detects full-row or composite-key duplicates |
| **Custom Rules** | Arbitrary validation functions per field |
| **Spot Check** | Random sample verification of required fields |
| **Historical Delta** | Compares current run with previous for regression detection |

---

## Pipeline

The scraping pipeline is a composable sequence of stages, each with independent error handling and timing:

```
┌───────────┐   ┌─────────┐   ┌───────┐   ┌───────┐
│ Configure │──▶│ Connect │──▶│ Fetch │──▶│ Parse │
└───────────┘   └─────────┘   └───────┘   └───┬───┘
                                               │
┌────────┐   ┌───────┐   ┌───────────┐   ┌────▼─────┐
│ Report │◀──│ Store │◀──│ Transform │◀──│ Validate │
└────────┘   └───────┘   └───────────┘   └──────────┘
```

```typescript
import { ScrapePipeline } from 'web-scraper-toolkit';

const pipeline = new ScrapePipeline({
  scraperConfig: { baseUrl: 'https://example.com', ... },
  parser: new CheerioParser(),
  parseOptions: { selector: '.product-card' },
  validator: new SanityChecker(),
  validatorConfig: { fieldRules: [...] },
  storage: new JsonStorage(),
  storageOptions: { outputPath: './output', filename: 'products' },
  transform: (data) => data.filter(item => item.price > 0),
});

pipeline.on('stage', (stage) => console.log(`Running: ${stage}`));
pipeline.on('complete', (result) => console.log(`Done: ${result.data.length} items`));

const result = await pipeline.run();
```

---

## Testing

```bash
# Run all tests
npm test

# Run with coverage
npm test -- --coverage

# Run unit tests only
npm run test:unit

# Run integration tests only
npm run test:integration

# Watch mode
npm run test:watch
```

Tests are structured in two layers:
- **Unit tests**: Isolated logic testing (retry strategy, rate limiter, sanity checker)
- **Integration tests**: Full pipeline flow with mocked HTTP layer

---

## Docker

```bash
# Build
docker build -t web-scraper-toolkit .

# Run
docker run --rm \
  -v $(pwd)/output:/app/output \
  -e LOG_LEVEL=info \
  -e BROWSER_HEADLESS=true \
  web-scraper-toolkit

# Using docker-compose
docker-compose up
```

The Dockerfile uses multi-stage builds:
1. **Build stage**: Compiles TypeScript
2. **Runtime stage**: Slim Node.js image with Chromium dependencies, runs as non-root user

---

## API Reference

### `ScrapePipeline<T>`

Orchestrates the full scraping workflow.

```typescript
new ScrapePipeline(config: PipelineConfig<T>)
pipeline.run(): Promise<PipelineResult<T>>
pipeline.on('stage', (stage: PipelineStage) => void)
pipeline.on('complete', (result: PipelineResult<T>) => void)
pipeline.on('error', (error: Error, partial: PipelineResult<T>) => void)
```

### `BaseScraper<T>`

Abstract base class with retry, circuit breaker, and lifecycle hooks.

```typescript
abstract class BaseScraper<T> {
  scrape(config: IScraperConfig): Promise<ScrapedData<T>>
  validate(data: ScrapedData<T>): Promise<ValidationResult>
  abort(): Promise<void>
  getMetrics(): ScraperMetrics
  // Hooks for subclasses:
  protected abstract execute(config, correlationId): Promise<T[]>
  protected beforeScrape(config): Promise<void>
  protected afterScrape(result): Promise<void>
  protected onError(error, config): Promise<void>
}
```

### `SanityChecker<T>`

Data validation engine with configurable rules.

```typescript
class SanityChecker<T> implements IDataValidator<T> {
  validate(data: T[], config: SanityCheckConfig): Promise<ValidationResult>
  compareWithPrevious(current: T[], previous: T[], config): Promise<ValidationResult>
}
```

### `RateLimiter`

Token bucket rate limiter with per-domain isolation.

```typescript
class RateLimiter {
  acquire(domain?: string): Promise<void>
  getAvailableTokens(domain?: string): number
  getWaitTime(domain?: string): number
  reset(): void
}
```

### `BrowserManager`

Manages a pool of Puppeteer browser instances.

```typescript
class BrowserManager {
  launch(): Promise<Browser>
  newPage(browser?: Browser): Promise<Page>
  closePage(page: Page): Promise<void>
  shutdown(): Promise<void>
  get activeInstances(): number
}
```

### `ProxyRotator`

Health-checked proxy rotation with LRU selection.

```typescript
class ProxyRotator {
  getNext(): ProxyConfig
  reportSuccess(proxy: ProxyConfig, responseMs: number): void
  reportFailure(proxy: ProxyConfig): void
  getHealthReport(): Array<{ proxy: string; healthy: boolean; ... }>
}
```

---

## Project Structure

```
src/
├── core/              # Domain: interfaces, entities, error hierarchy
├── infrastructure/    # Adapters: browser, HTTP, parsers, storage, logging
├── application/       # Use cases: scrapers, validators, pipeline, strategies
└── config/            # Environment-based configuration with Zod validation
```

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Write tests for new functionality
4. Ensure all tests pass (`npm test`)
5. Ensure code compiles (`npm run typecheck`)
6. Lint your code (`npm run lint`)
7. Commit with conventional commits (`feat: add proxy health dashboard`)
8. Push and open a Pull Request

---

## License

MIT — see [LICENSE](./LICENSE) for details.
