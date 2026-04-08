import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { authRoutes } from './routes/auth';
import { webhookRoutes } from './routes/webhooks';
import { healthRoutes } from './routes/health';
import { organizationRoutes } from './routes/organizations';
import { errorHandler } from './middleware/error-handler';
import { registerSecurityHeaders } from './middleware/security-headers';
import { registerCircuitBreaker } from './middleware/circuit-breaker';
import { appRouter } from './trpc/router';
import { createContext } from './trpc/context';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '@analytics/db';

export async function buildApp(opts: { testing?: boolean; db?: DbClient } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.testing ? false : { level: process.env['LOG_LEVEL'] ?? 'info' },
    trustProxy: true,
    ...(opts.testing ? { disableRequestLogging: true } : {}),
  });

  // Attach DB to Fastify instance for use in route handlers
  if (opts.db) {
    (app as any).db = opts.db;
  }

  // Security headers (OWASP A05)
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
      },
    },
    hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: true },
    frameguard: { action: 'deny' },
    noSniff: true,
    xPoweredBy: false,
  });

  // CORS
  await app.register(cors, {
    origin: process.env['ALLOWED_ORIGINS']?.split(',') ?? ['http://localhost:3000'],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  // Rate limiting (OWASP protection)
  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    redis: undefined, // Configured per-route for critical endpoints
  });

  // Cookie parser (for session cookies — HttpOnly, Secure, SameSite)
  await app.register(cookie, {
    secret: process.env['COOKIE_SECRET'] ?? 'fallback-secret-change-in-production',
  });

  // Security headers (additional to helmet)
  if (!opts.testing) {
    registerSecurityHeaders(app);
    registerCircuitBreaker(app, {
      failureThreshold: 5,
      resetTimeout: 60000,
      monitoredServices: ['stripe'],
    });
  }

  // tRPC router
  if (opts.db) {
    await app.register(fastifyTRPCPlugin, {
      prefix: '/api/trpc',
      trpcOptions: {
        router: appRouter,
        createContext: createContext({ db: opts.db }),
      },
    });
  }

  // Routes
  await app.register(healthRoutes, { prefix: '/' });
  await app.register(authRoutes, { prefix: '/api/auth' });
  await app.register(webhookRoutes, { prefix: '/api/webhooks' });
  await app.register(organizationRoutes, { prefix: '/api' });

  // Centralized error handler
  app.setErrorHandler(errorHandler);

  return app;
}
