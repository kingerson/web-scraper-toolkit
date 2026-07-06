import { ProxyConfig } from '../../core/interfaces/scraper.interface';
import { ProxyError } from '../../core/errors/scraper-errors';
import logger from '../logging/logger';

interface ProxyHealth {
  proxy: ProxyConfig;
  failures: number;
  lastUsed: number;
  lastFailure: number;
  avgResponseMs: number;
  totalRequests: number;
}

export class ProxyRotator {
  private readonly proxies: Map<string, ProxyHealth> = new Map();
  private readonly maxFailures: number;
  private readonly cooldownMs: number;

  constructor(
    proxyList: ProxyConfig[],
    options: { maxFailures?: number; cooldownMs?: number } = {},
  ) {
    this.maxFailures = options.maxFailures ?? 5;
    this.cooldownMs = options.cooldownMs ?? 60_000;

    for (const proxy of proxyList) {
      const key = this.proxyKey(proxy);
      this.proxies.set(key, {
        proxy,
        failures: 0,
        lastUsed: 0,
        lastFailure: 0,
        avgResponseMs: 0,
        totalRequests: 0,
      });
    }
  }

  /**
   * Get the next healthy proxy using least-recently-used strategy.
   * Skips proxies that have exceeded failure threshold and are in cooldown.
   */
  getNext(): ProxyConfig {
    const now = Date.now();
    let best: ProxyHealth | null = null;

    for (const health of this.proxies.values()) {
      if (health.failures >= this.maxFailures) {
        if (now - health.lastFailure < this.cooldownMs) {
          continue;
        }
        // Reset after cooldown for retry
        health.failures = 0;
        logger.info('Proxy recovered from cooldown', {
          proxy: this.proxyKey(health.proxy),
        });
      }

      if (!best || health.lastUsed < best.lastUsed) {
        best = health;
      }
    }

    if (!best) {
      throw new ProxyError(
        'No healthy proxies available',
        undefined,
        { totalProxies: this.proxies.size },
      );
    }

    best.lastUsed = now;
    best.totalRequests++;

    return best.proxy;
  }

  /**
   * Report a successful request through a proxy.
   */
  reportSuccess(proxy: ProxyConfig, responseMs: number): void {
    const key = this.proxyKey(proxy);
    const health = this.proxies.get(key);
    if (!health) return;

    // Rolling average
    health.avgResponseMs =
      (health.avgResponseMs * (health.totalRequests - 1) + responseMs) /
      health.totalRequests;
    health.failures = Math.max(0, health.failures - 1);
  }

  /**
   * Report a failed request through a proxy.
   */
  reportFailure(proxy: ProxyConfig): void {
    const key = this.proxyKey(proxy);
    const health = this.proxies.get(key);
    if (!health) return;

    health.failures++;
    health.lastFailure = Date.now();

    if (health.failures >= this.maxFailures) {
      logger.warn('Proxy marked unhealthy', {
        proxy: key,
        failures: health.failures,
        cooldownMs: this.cooldownMs,
      });
    }
  }

  /**
   * Get health status of all proxies.
   */
  getHealthReport(): Array<{ proxy: string; healthy: boolean; failures: number; avgMs: number }> {
    const now = Date.now();
    const report: Array<{ proxy: string; healthy: boolean; failures: number; avgMs: number }> = [];

    for (const [key, health] of this.proxies) {
      const inCooldown =
        health.failures >= this.maxFailures && now - health.lastFailure < this.cooldownMs;

      report.push({
        proxy: key,
        healthy: !inCooldown,
        failures: health.failures,
        avgMs: Math.round(health.avgResponseMs),
      });
    }

    return report;
  }

  get size(): number {
    return this.proxies.size;
  }

  private proxyKey(proxy: ProxyConfig): string {
    return `${proxy.host}:${proxy.port}`;
  }
}
