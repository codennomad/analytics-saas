import type { FastifyInstance } from 'fastify';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  // Liveness probe — always returns 200 if process is alive
  app.get('/health', async (_request, reply) => {
    return reply.send({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Readiness probe — checks downstream services
  app.get('/health/ready', async (_request, reply) => {
    // TODO: add DB + Redis checks
    return reply.send({ status: 'ready', timestamp: new Date().toISOString() });
  });
}
