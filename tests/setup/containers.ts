import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import * as schema from '@analytics/db';
import { beforeAll, afterAll } from 'vitest';

// Global state for containers
let pgContainer: StartedPostgreSqlContainer;
let redisContainer: StartedRedisContainer;
let chContainer: StartedTestContainer;
let pool: Pool;
let _db: NodePgDatabase<typeof schema>;

export function getDb(): NodePgDatabase<typeof schema> {
  if (!_db) throw new Error('DB not initialized — call setupTestContainers first');
  return _db;
}

export function getRedisUrl(): string {
  const url = process.env['REDIS_URL'];
  if (!url) throw new Error('REDIS_URL not set — containers not started yet');
  return url;
}

export function getClickHouseUrl(): string {
  const url = process.env['CLICKHOUSE_URL'];
  if (!url) throw new Error('CLICKHOUSE_URL not set — containers not started yet');
  return url;
}

async function runPgMigrations(pool: Pool): Promise<void> {
  const migrationSql = readFileSync(
    resolve(__dirname, '../../packages/db/migrations/001_initial_schema.sql'),
    'utf-8',
  );
  // Use a dedicated client for multi-statement migration execution
  const client = await pool.connect();
  try {
    await client.query(migrationSql);
  } finally {
    client.release();
  }
}

async function runClickHouseMigrations(chUrl: string): Promise<void> {
  const migrationSql = readFileSync(
    resolve(__dirname, '../../packages/db/migrations/clickhouse/001_events_schema.sql'),
    'utf-8',
  );
  // Execute each statement separately (ClickHouse HTTP API requires POST for DDL)
  const statements = migrationSql.split(';').map(s => s.trim()).filter(Boolean);
  for (const stmt of statements) {
    const res = await fetch(chUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: stmt,
    });
    if (!res.ok) {
      const body = await res.text();
      // Ignore "already exists" errors during test re-runs
      if (!body.includes('already exists') && !body.includes('Code: 57')) {
        throw new Error(`ClickHouse migration failed: ${body}`);
      }
    }
  }
}

// Use beforeAll/afterAll at module level for Vitest globalSetup equivalent
beforeAll(async () => {
  console.log('[containers] Starting test containers...');

  [pgContainer, redisContainer, chContainer] = await Promise.all([
    new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('test_analytics')
      .withUsername('test')
      .withPassword('test')
      .start(),
    new RedisContainer('redis:7-alpine').start(),
    new GenericContainer('clickhouse/clickhouse-server:23.8')
      .withExposedPorts(8123, 9000)
      .start(),
  ]);

  const pgUrl = pgContainer.getConnectionUri();
  const redisUrl = `redis://${redisContainer.getHost()}:${redisContainer.getMappedPort(6379)}`;
  const chHost = chContainer.getHost();
  const chPort = chContainer.getMappedPort(8123);
  const chUrl = `http://${chHost}:${chPort}`;

  process.env['DATABASE_URL'] = pgUrl;
  process.env['REDIS_URL'] = redisUrl;
  process.env['CLICKHOUSE_URL'] = chUrl;
  process.env['JWT_SECRET'] = 'test-secret-minimum-32-characters-long!!';
  process.env['STRIPE_WEBHOOK_SECRET'] = 'whsec_test_secret';
  process.env['STRIPE_SECRET_KEY'] = 'sk_test_fake';
  process.env['COOKIE_SECRET'] = 'test-cookie-secret-32-chars-long!!';

  pool = new Pool({ connectionString: pgUrl });
  _db = drizzle(pool, { schema });

  await Promise.all([
    runPgMigrations(pool),
    runClickHouseMigrations(chUrl),
  ]);

  console.log('[containers] Containers ready');
}, 120_000);

afterAll(async () => {
  await pool?.end();
  await Promise.all([
    pgContainer?.stop(),
    redisContainer?.stop(),
    chContainer?.stop(),
  ]);
  console.log('[containers] Containers stopped');
});
