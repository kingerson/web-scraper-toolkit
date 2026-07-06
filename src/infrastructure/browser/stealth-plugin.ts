import type { Page } from 'puppeteer';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:126.0) Gecko/20100101 Firefox/126.0',
  'Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0',
];

const VIEWPORT_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1536, height: 864 },
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1600, height: 900 },
];

const WEBGL_RENDERERS = [
  'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.5)',
  'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 Ti, OpenGL 4.5)',
  'ANGLE (AMD, AMD Radeon RX 580, OpenGL 4.5)',
  'ANGLE (Intel, Intel(R) Iris(R) Plus Graphics, OpenGL 4.1)',
];

const LANGUAGES_SETS = [
  ['en-US', 'en'],
  ['en-GB', 'en'],
  ['en-US', 'en', 'es'],
  ['en-US', 'en', 'fr'],
];

export function getRandomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

export function getRandomViewport(): { width: number; height: number } {
  return VIEWPORT_SIZES[Math.floor(Math.random() * VIEWPORT_SIZES.length)];
}

export async function applyStealthSettings(page: Page): Promise<void> {
  const userAgent = getRandomUserAgent();
  const viewport = getRandomViewport();
  const languages = LANGUAGES_SETS[Math.floor(Math.random() * LANGUAGES_SETS.length)];
  const renderer = WEBGL_RENDERERS[Math.floor(Math.random() * WEBGL_RENDERERS.length)];

  await page.setUserAgent(userAgent);
  await page.setViewport(viewport);

  await page.evaluateOnNewDocument(
    (args: { languages: string[]; renderer: string }) => {
      // Remove webdriver flag
      Object.defineProperty(navigator, 'webdriver', { get: () => false });

      // Override languages
      Object.defineProperty(navigator, 'languages', {
        get: () => args.languages,
      });

      // Override plugins to look like a real browser
      Object.defineProperty(navigator, 'plugins', {
        get: () => {
          return [
            { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer' },
            { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai' },
            { name: 'Native Client', filename: 'internal-nacl-plugin' },
          ];
        },
      });

      // Override WebGL renderer
      const getParameterOrig = WebGLRenderingContext.prototype.getParameter;
      WebGLRenderingContext.prototype.getParameter = function (parameter: number) {
        const UNMASKED_RENDERER_WEBGL = 0x9246;
        const UNMASKED_VENDOR_WEBGL = 0x9245;
        if (parameter === UNMASKED_RENDERER_WEBGL) return args.renderer;
        if (parameter === UNMASKED_VENDOR_WEBGL) return 'Google Inc.';
        return getParameterOrig.call(this, parameter);
      };

      // Override permissions query
      const originalQuery = window.navigator.permissions.query.bind(
        window.navigator.permissions,
      );
      window.navigator.permissions.query = (parameters: PermissionDescriptor) => {
        if (parameters.name === 'notifications') {
          return Promise.resolve({ state: 'denied', onchange: null } as PermissionStatus);
        }
        return originalQuery(parameters);
      };

      // Chrome-specific properties
      Object.defineProperty(window, 'chrome', {
        writable: true,
        value: {
          runtime: { id: undefined },
          loadTimes: () => ({}),
          csi: () => ({}),
        },
      });
    },
    { languages, renderer },
  );
}

interface Point {
  x: number;
  y: number;
}

/**
 * Generate human-like mouse movement path using Bezier curves.
 * Returns intermediate points between start and end.
 */
export function generateMousePath(start: Point, end: Point, steps: number = 25): Point[] {
  const controlPoint1: Point = {
    x: start.x + (end.x - start.x) * 0.25 + (Math.random() - 0.5) * 100,
    y: start.y + (end.y - start.y) * 0.25 + (Math.random() - 0.5) * 100,
  };
  const controlPoint2: Point = {
    x: start.x + (end.x - start.x) * 0.75 + (Math.random() - 0.5) * 100,
    y: start.y + (end.y - start.y) * 0.75 + (Math.random() - 0.5) * 100,
  };

  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * start.x +
      3 * u * u * t * controlPoint1.x +
      3 * u * t * t * controlPoint2.x +
      t * t * t * end.x;
    const y =
      u * u * u * start.y +
      3 * u * u * t * controlPoint1.y +
      3 * u * t * t * controlPoint2.y +
      t * t * t * end.y;
    points.push({ x: Math.round(x), y: Math.round(y) });
  }
  return points;
}

/**
 * Simulate human-like mouse movement on a page.
 */
export async function humanMouseMove(
  page: Page,
  targetX: number,
  targetY: number,
): Promise<void> {
  const start = { x: Math.random() * 200, y: Math.random() * 200 };
  const end = { x: targetX, y: targetY };
  const path = generateMousePath(start, end);

  for (const point of path) {
    await page.mouse.move(point.x, point.y);
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 10 + 5));
  }
}
