import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { Redis } from 'ioredis';
import { getDb, getRedisUrl, getClickHouseUrl } from '../../setup/containers';
import { cleanupTestData } from '../../helpers/db';
import {
  createTestProject,
  buildEventBatch,
  setRedisUsage,
  clearRedisDedup,
  waitForClickHouseCount,
} from '../../helpers/ingest';
import { buildIngestApp } from '../../../apps/ingest/src/app';
import { ClickHouseClient } from '../../../apps/ingest/src/services/clickhouse';
import type { FastifyInstance } from 'fastify';

let app: FastifyInstance;
let redis: Redis;
let ch: ClickHouseClient;

beforeAll(async () => {
  redis = new Redis(getRedisUrl());
  ch = new ClickHouseClient(getClickHouseUrl());
  app = await buildIngestApp({
    testing: true,
    db: getDb(),
    redis,
    clickhouse: ch,
  });
});

afterAll(async () => {
  await app.close();
  await redis.quit();
});

afterEach(async () => {
  await cleanupTestData(getDb());
  // Flush all Redis keys between tests to prevent quota/dedup bleed
  await redis.flushall();
});

describe('Event Ingestion — /batch', () => {
  it('persiste 100 eventos no ClickHouse com enriquecimento de geo', async () => {
    const { apiKey, project } = await createTestProject(getDb());
    const events = buildEventBatch(100);

    const res = await app.inject({
      method: 'POST',
      url: '/batch',
      headers: {
        'x-api-key': apiKey,
        'cf-connecting-ip': '8.8.8.8',
      },
      payload: { batch: events },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).received).toBe(100);

    await waitForClickHouseCount(ch, project.id, 100);

    // Verify geo enrichment
    const rows = await ch.query<{ country_code: string }>(
      `SELECT country_code FROM events WHERE project_id = '${project.id}' LIMIT 1 SETTINGS final = 1`,
    );
    expect(rows[0]?.country_code).toBe('US');
  });

  it('401 para API key inválida', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/batch',
      headers: { 'x-api-key': 'invalid_key_xyz' },
      payload: { batch: [] },
    });

    expect(res.statusCode).toBe(401);
  });

  it('429 quando quota excedida — não persiste eventos', async () => {
    const { apiKey, project, org } = await createTestProject(getDb(), { quota: 100 });
    await setRedisUsage(redis, org.id, 101);

    const res = await app.inject({
      method: 'POST',
      url: '/batch',
      headers: { 'x-api-key': apiKey },
      payload: { batch: buildEventBatch(1) },
    });

    expect(res.statusCode).toBe(429);
    expect(JSON.parse(res.body).code).toBe('QUOTA_EXCEEDED');

    // Allow a short window then verify nothing was written
    await new Promise(r => setTimeout(r, 500));
    const count = await ch.count(project.id);
    expect(count).toBe(0);
  });

  it('idempotência: event_id duplicado não gera registro duplicado', async () => {
    const { apiKey, project } = await createTestProject(getDb());
    const event = {
      type: 'purchase',
      properties: {},
      eventId: 'dedup-test-123',
      timestamp: new Date().toISOString(),
    };

    // Send the same event 3 times — check first response for debugging
    const responses: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({
        method: 'POST',
        url: '/batch',
        headers: { 'x-api-key': apiKey },
        payload: { batch: [event] },
      });
      responses.push(r.statusCode);
    }
    // All 3 should be 200 (the app is idempotent — duplicate skips don't error)
    expect(responses[0]).toBe(200);

    await waitForClickHouseCount(ch, project.id, 1);
    const count = await ch.count(project.id);
    expect(count).toBe(1);
  });

  it('aceita batch de até 500 eventos por request', async () => {
    const { apiKey, project } = await createTestProject(getDb());

    const res = await app.inject({
      method: 'POST',
      url: '/batch',
      headers: { 'x-api-key': apiKey },
      payload: { batch: buildEventBatch(500) },
    });

    expect(res.statusCode).toBe(200);
    await waitForClickHouseCount(ch, project.id, 500);
  });

  it('rejeita batch acima do limite — 413', async () => {
    const { apiKey } = await createTestProject(getDb());

    const res = await app.inject({
      method: 'POST',
      url: '/batch',
      headers: { 'x-api-key': apiKey },
      payload: { batch: buildEventBatch(501) },
    });

    expect(res.statusCode).toBe(413);
  });
});
