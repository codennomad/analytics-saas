// --- OpenTelemetry Instrumentation (MUST be first import) ---
import './telemetry';

import { createDbClient } from '@analytics/db';
import { Redis } from 'ioredis';
import { buildIngestApp } from './app';
import { ClickHouseClient } from './services/clickhouse';

const db = createDbClient();
const redis = new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379');
const clickhouse = new ClickHouseClient(process.env['CLICKHOUSE_URL'] ?? 'http://localhost:8123');

const PORT = Number(process.env['PORT'] ?? 3002);
const HOST = process.env['HOST'] ?? '0.0.0.0';

async function start() {
  const app = await buildIngestApp({ db, redis, clickhouse });

  app.addHook('onClose', async () => {
    await redis.quit();
    redis.disconnect();
  });

  try {
    await app.listen({ port: PORT, host: HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
