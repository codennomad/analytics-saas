import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeout: number;
  monitoredServices?: string[];
}

enum CircuitState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN',
}

class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private lastFailureTime: number | null = null;
  private successCount = 0;

  constructor(
    private readonly name: string,
    private readonly options: CircuitBreakerOptions
  ) {}

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === CircuitState.OPEN) {
      if (this.shouldAttemptReset()) {
        console.log(`[CircuitBreaker:${this.name}] Moving to HALF_OPEN state`);
        this.state = CircuitState.HALF_OPEN;
      } else {
        throw new Error(`Circuit breaker is OPEN for ${this.name}`);
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failureCount = 0;
    this.lastFailureTime = null;

    if (this.state === CircuitState.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= 3) {
        console.log(`[CircuitBreaker:${this.name}] Moving to CLOSED state (recovered)`);
        this.state = CircuitState.CLOSED;
        this.successCount = 0;
      }
    }
  }

  private onFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.failureCount >= this.options.failureThreshold) {
      console.log(`[CircuitBreaker:${this.name}] Moving to OPEN state (failures: ${this.failureCount})`);
      this.state = CircuitState.OPEN;
    }
  }

  private shouldAttemptReset(): boolean {
    if (!this.lastFailureTime) return false;
    const elapsed = Date.now() - this.lastFailureTime;
    return elapsed >= this.options.resetTimeout;
  }

  getState(): CircuitState {
    return this.state;
  }
}

const circuitBreakers = new Map<string, CircuitBreaker>();

export function registerCircuitBreaker(
  app: FastifyInstance,
  options: CircuitBreakerOptions = {
    failureThreshold: 5,
    resetTimeout: 60000, // 1 minute
    monitoredServices: ['stripe', 'external-api'],
  }
) {
  // Create circuit breakers for monitored services
  for (const service of options.monitoredServices || []) {
    circuitBreakers.set(service, new CircuitBreaker(service, options));
  }

  // Route to check circuit breaker status
  app.get('/health/circuit-breaker', async (request: FastifyRequest, reply: FastifyReply) => {
    const status: Record<string, string> = {};
    for (const [name, breaker] of circuitBreakers.entries()) {
      status[name] = breaker.getState();
    }
    return reply.send(status);
  });

  console.log('[CircuitBreaker] Registered circuit breakers for:', options.monitoredServices);
}

export function getCircuitBreaker(name: string): CircuitBreaker | undefined {
  return circuitBreakers.get(name);
}

export { CircuitBreaker, CircuitState };
