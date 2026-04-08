// --- OpenTelemetry Instrumentation (MUST be first import) ---
import './telemetry';

import closeWithGrace from 'close-with-grace';
import { buildApp } from './app';
import { createDbClient } from '@analytics/db';

const PORT = Number(process.env['PORT'] ?? 3001);
const HOST = process.env['HOST'] ?? '0.0.0.0';

async function start(): Promise<void> {
  const db = createDbClient();
  const app = await buildApp({ db });

  // Graceful shutdown — drains connections before exiting (SIGTERM from k8s/Docker)
  closeWithGrace({ delay: 500 }, async ({ err }) => {
    if (err) {
      app.log.error(err, 'server closing due to error');
    }
    await app.close();
  });

  try {
    await app.listen({ port: PORT, host: HOST });
    app.log.info({ port: PORT }, 'API server started');
  } catch (err) {
    app.log.error(err, 'Failed to start server');
    process.exit(1);
  }
}

void start();
