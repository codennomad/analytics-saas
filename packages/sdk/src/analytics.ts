import type { AnalyticsConfig, EventPayload } from './types';

const DEFAULT_FLUSH_INTERVAL_MS = 3_000;
const DEFAULT_MAX_BATCH_SIZE = 50;

/**
 * Analytics SDK — embeddable TypeScript client.
 *
 * Supports browser (uses navigator.sendBeacon on beforeunload) and Node.js.
 * Batches events and flushes automatically on interval or batch size limit.
 * Retry-on-failure: events are re-enqueued at the front of the queue.
 */
export class Analytics {
  private readonly config: Required<AnalyticsConfig>;
  private queue: EventPayload[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: AnalyticsConfig) {
    this.config = {
      flushInterval: DEFAULT_FLUSH_INTERVAL_MS,
      maxBatchSize: DEFAULT_MAX_BATCH_SIZE,
      debug: false,
      ...config,
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => {
        this.flushSync();
      });
    }
  }

  /**
   * Tracks a custom event.
   */
  track(event: string, properties?: Record<string, unknown>): void {
    this.enqueue({
      type: 'track',
      event,
      properties: properties ?? {},
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Identifies a user with optional traits.
   */
  identify(userId: string, traits?: Record<string, unknown>): void {
    this.enqueue({
      type: 'identify',
      userId,
      traits: traits ?? {},
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Tracks a page view. Only works in browser — requires `window.location`.
   */
  page(name?: string, properties?: Record<string, unknown>): void {
    const browserProps =
      typeof window !== 'undefined'
        ? { url: window.location.href, referrer: document.referrer }
        : {};
    
    const payload: EventPayload = {
      type: 'page',
      properties: { ...browserProps, ...properties },
      timestamp: new Date().toISOString(),
    };
    if (name !== undefined) payload.name = name;
    
    this.enqueue(payload);
  }

  /**
   * Flushes all queued events to the ingest endpoint.
   * Errors cause the batch to be re-enqueued for retry.
   */
  async flush(): Promise<void> {
    if (this.queue.length === 0) return;

    const batch = this.queue.splice(0, this.config.maxBatchSize);

    try {
      await fetch(`${this.config.endpoint}/batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': this.config.apiKey,
        },
        body: JSON.stringify({ batch }),
        keepalive: true,
      });
    } catch (error) {
      // Retry: re-enqueue at the front of the queue
      this.queue.unshift(...batch);
      if (this.config.debug) {
        console.error('[Analytics] Flush failed:', error);
      }
      // Schedule immediate retry — if back at capacity, flush right away;
      // otherwise wait the normal flush interval.
      if (this.queue.length >= this.config.maxBatchSize) {
        void this.flush();
      } else {
        this.scheduleFlush();
      }
    }
  }

  /**
   * Synchronously sends queued events using navigator.sendBeacon.
   * Used on `beforeunload` to prevent data loss.
   */
  private flushSync(): void {
    if (this.queue.length === 0) return;
    const payload = JSON.stringify({ batch: this.queue });
    navigator.sendBeacon(`${this.config.endpoint}/batch`, payload);
    this.queue = [];
  }

  private enqueue(payload: EventPayload): void {
    this.queue.push(payload);
    if (this.queue.length >= this.config.maxBatchSize) {
      this.cancelFlushTimer();
      void this.flush();
    } else {
      this.scheduleFlush();
    }
  }

  private scheduleFlush(): void {
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.config.flushInterval);
  }

  private cancelFlushTimer(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }
}
