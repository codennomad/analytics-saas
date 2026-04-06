import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Analytics } from '@analytics/sdk';

describe('Analytics SDK', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Reset timers
    vi.useRealTimers();
  });

  it('flush automático ao atingir maxBatchSize', async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    global.fetch = mockFetch;

    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test', maxBatchSize: 3 });
    sdk.track('e1');
    sdk.track('e2');
    sdk.track('e3');

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledOnce());

    const body = JSON.parse(mockFetch.mock.calls[0]![1].body) as { batch: unknown[] };
    expect(body.batch).toHaveLength(3);
  });

  it('re-enfileira e retenta após falha de rede', async () => {
    const mockFetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    global.fetch = mockFetch;

    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test', maxBatchSize: 1 });
    sdk.track('ev');

    await vi.waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
  });

  it('usa navigator.sendBeacon no beforeunload (não perde dados)', () => {
    const beacon = vi.fn().mockReturnValue(true);
    // Setup browser-like environment
    Object.defineProperty(global, 'window', {
      value: {
        addEventListener: vi.fn((event: string, handler: EventListenerOrEventListenerObject) => {
          if (event === 'beforeunload') {
            // Store handler for manual dispatch
            (global as unknown as { __beforeunloadHandler: typeof handler }).__beforeunloadHandler = handler;
          }
        }),
        location: { href: 'https://test.com' },
        dispatchEvent: (e: Event) => {
          const handler = (global as unknown as { __beforeunloadHandler?: EventListenerOrEventListenerObject }).__beforeunloadHandler;
          if (handler) {
            if (typeof handler === 'function') handler(e);
            else handler.handleEvent(e);
          }
          return true;
        },
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(global, 'navigator', {
      value: { sendBeacon: beacon },
      writable: true,
      configurable: true,
    });

    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test' });
    sdk.track('last');
    window.dispatchEvent(new Event('beforeunload'));

    expect(beacon).toHaveBeenCalledWith('https://i.test/batch', expect.any(String));
  });
});
