import type { FastifyInstance } from 'fastify';

let isShuttingDown = false;

// --- Set shutdown flag on SIGTERM ---
process.on('SIGTERM', () => {
  console.log('[Health] SIGTERM received, marking as not ready');
  isShuttingDown = true;
});

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  // Liveness probe — always returns 200 if process is alive
  app.get('/health', async (_request, reply) => {
    return reply.send({ 
      status: 'ok', 
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  });

  // Readiness probe — checks downstream services
  app.get('/health/ready', async (_request, reply) => {
    if (isShuttingDown) {
      return reply.code(503).send({
        status: 'not_ready',
        reason: 'shutting_down',
      });
    }

    const checks: Record<string, boolean> = {};

    // Check database connection
    const db = (app as any).db;
    if (db) {
      try {
        await db.execute('SELECT 1');
        checks.database = true;
      } catch (error) {
        checks.database = false;
      }
    }

    const allHealthy = Object.values(checks).every((v) => v);

    if (!allHealthy) {
      return reply.code(503).send({
        status: 'not_ready',
        checks,
      });
    }

    return reply.send({ 
      status: 'ready', 
      checks,
      timestamp: new Date().toISOString() 
    });
  });
}
