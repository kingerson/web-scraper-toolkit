import type { Page } from 'puppeteer';
import { humanMouseMove } from '../../infrastructure/browser/stealth-plugin';
import logger from '../../infrastructure/logging/logger';

/**
 * Gaussian random using Box-Muller transform.
 * Returns a value centered on `mean` with the given `stddev`.
 */
function gaussianRandom(mean: number, stddev: number): number {
  const u1 = Math.random();
  const u2 = Math.random();
  const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  return Math.max(0, z0 * stddev + mean);
}

/**
 * Sleep for a random duration drawn from a gaussian distribution.
 * More human-like than uniform random — most delays cluster around the mean.
 */
export async function humanDelay(
  meanMs: number = 2000,
  stddevMs: number = 500,
): Promise<void> {
  const delay = gaussianRandom(meanMs, stddevMs);
  await new Promise((resolve) => setTimeout(resolve, delay));
}

/**
 * Simulate human-like scrolling behavior.
 * Scrolls in small, variable increments with pauses.
 */
export async function humanScroll(page: Page): Promise<void> {
  const scrollSteps = Math.floor(Math.random() * 5) + 3;

  for (let i = 0; i < scrollSteps; i++) {
    const distance = Math.floor(gaussianRandom(300, 100));
    await page.evaluate((d) => {
      window.scrollBy({ top: d, behavior: 'smooth' });
    }, distance);

    await humanDelay(800, 300);
  }
}

/**
 * Randomize viewport to avoid fingerprint consistency.
 */
export async function randomizeViewport(page: Page): Promise<void> {
  const widthBase = [1280, 1366, 1440, 1536, 1920];
  const heightBase = [720, 768, 900, 864, 1080];

  const width = widthBase[Math.floor(Math.random() * widthBase.length)] +
    Math.floor(Math.random() * 20) - 10;
  const height = heightBase[Math.floor(Math.random() * heightBase.length)] +
    Math.floor(Math.random() * 20) - 10;

  await page.setViewport({
    width,
    height,
    deviceScaleFactor: Math.random() > 0.5 ? 2 : 1,
  });
}

/**
 * Attempt to find and click common cookie consent buttons.
 */
export async function acceptCookies(page: Page): Promise<boolean> {
  const selectors = [
    '[id*="accept"]',
    '[class*="accept"]',
    'button[aria-label*="accept"]',
    '[id*="consent"] button',
    '[class*="consent"] button',
    '[id*="cookie"] button',
    '[class*="cookie-banner"] button',
    'button:has-text("Accept")',
    'button:has-text("Accept All")',
    'button:has-text("I Agree")',
    'button:has-text("OK")',
    'button:has-text("Got it")',
  ];

  for (const selector of selectors) {
    try {
      const button = await page.$(selector);
      if (button) {
        const box = await button.boundingBox();
        if (box) {
          await humanMouseMove(page, box.x + box.width / 2, box.y + box.height / 2);
          await humanDelay(300, 100);
          await button.click();
          logger.debug('Cookie consent accepted', { selector });
          return true;
        }
      }
    } catch {
      // Selector didn't match, try next
    }
  }

  return false;
}

/**
 * Detect common honeypot fields that bots might fill in.
 * Returns true if a honeypot trap was detected.
 */
export async function detectHoneypot(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const honeypotPatterns = [
      'input[style*="display:none"]',
      'input[style*="display: none"]',
      'input[style*="visibility:hidden"]',
      'input[style*="visibility: hidden"]',
      'input[style*="position:absolute"][style*="left:-"]',
      'input[tabindex="-1"][autocomplete="off"]',
      'input[name="honeypot"]',
      'input[name="hp"]',
      'input[name="trap"]',
      '.honeypot input',
      '.hp-field input',
    ];

    for (const selector of honeypotPatterns) {
      const elements = document.querySelectorAll(selector);
      if (elements.length > 0) return true;
    }

    return false;
  });
}

/**
 * Simulate random idle activity to appear human.
 */
export async function simulateIdleActivity(page: Page): Promise<void> {
  const actions = [
    async () => {
      // Random mouse wiggle
      const x = Math.random() * 800 + 100;
      const y = Math.random() * 600 + 100;
      await humanMouseMove(page, x, y);
    },
    async () => {
      // Small scroll up and down
      await page.evaluate(() => {
        window.scrollBy({ top: -50, behavior: 'smooth' });
      });
      await humanDelay(500, 200);
      await page.evaluate(() => {
        window.scrollBy({ top: 50, behavior: 'smooth' });
      });
    },
    async () => {
      // Just wait
      await humanDelay(1500, 500);
    },
  ];

  const action = actions[Math.floor(Math.random() * actions.length)];
  await action();
}
