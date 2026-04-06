import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { Redis } from 'ioredis';
import { createDbClient } from '@analytics/db';
import { apiKeys, projects, organizations } from '@analytics/db';
import { eq, and, isNull } from 'drizzle-orm';
import { resolveGeo } from './services/geo';
import { ClickHouseClient } from './services/clickhouse';
import type { FastifyInstance } from 'fastify';

const MAX_BATCH_SIZE = 500;

const eventSchema = z.object({
  type: z.string().min(1).max(100),
  properties: z.record(z.unknown()).optional().default({}),
  eventId: z.string().optional(),
  timestamp: z.string().datetime({ offset: true }).optional(),
  anonymousId: z.string().optional(),
  userId: z.string().optional(),
  sessionId: z.string().optional(),
  url: z.string().optional().default(''),
  referrer: z.string().optional().default(''),
  browser: z.string().optional().default(''),
  browserVersion: z.string().optional().default(''),
  os: z.string().optional().default(''),
  deviceType: z.string().optional().default('unknown'),
});

function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function usageKey(orgId: string): string {
  return `usage:${orgId}:${getCurrentMonth()}`;
}

/** Convert ISO 8601 string to ClickHouse-compatible DateTime64 string */
function toChDateTime(isoOrAny: string): string {
  // ClickHouse JSONEachRow expects "YYYY-MM-DD HH:MM:SS.FFF", not ISO 8601
  const d = new Date(isoOrAny);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  const ms = String(d.getUTCMilliseconds()).padStart(3, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}.${ms}`;
}

interface IngestAppOpts {
  testing?: boolean;
  db?: ReturnType<typeof createDbClient>;
  redis?: Redis;
  clickhouse?: ClickHouseClient;
}

export async function buildIngestApp(opts: IngestAppOpts = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.testing ? false : { level: process.env['LOG_LEVEL'] ?? 'info' },
    trustProxy: true,
  });

  const db = opts.db ?? createDbClient();
  const redis =
    opts.redis ??
    new Redis(process.env['REDIS_URL'] ?? 'redis://localhost:6379', { lazyConnect: true });
  const ch =
    opts.clickhouse ??
    new ClickHouseClient(process.env['CLICKHOUSE_URL'] ?? 'http://localhost:8123');

  await app.register(helmet, { crossOriginResourcePolicy: { policy: 'cross-origin' } });
  await app.register(cors, { origin: '*', methods: ['POST', 'OPTIONS'] });
  await app.register(rateLimit, { max: 1000, timeWindow: '1 minute' });

  // POST /batch
  app.post('/batch', async (request, reply) => {
    // 1. Validate API key presence
    const apiKeyHeader = request.headers['x-api-key'] as string | undefined;
    if (!apiKeyHeader) {
      return reply.code(401).send({ error: 'Missing X-API-Key header' });
    }

    // 2. Enforce batch size limit BEFORE heavy processing
    const rawBody = request.body as { batch?: unknown[] } | undefined;
    if (!rawBody || !Array.isArray(rawBody.batch)) {
      return reply.code(422).send({ error: 'Missing batch array' });
    }
    if (rawBody.batch.length > MAX_BATCH_SIZE) {
      return reply.code(413).send({ error: `Batch exceeds maximum of ${MAX_BATCH_SIZE} events` });
    }

    // 3. Validate API key against DB (prefix-scoped, constant-time compare)
    const keyPrefix = apiKeyHeader.slice(0, 10);
    const candidates = await db
      .select({
        id: apiKeys.id,
        keyHash: apiKeys.keyHash,
        projectId: apiKeys.projectId,
      })
      .from(apiKeys)
      .where(and(eq(apiKeys.keyPrefix, keyPrefix), eq(apiKeys.isActive, true), isNull(apiKeys.revokedAt)))
      .limit(10);

    let matchedKey: (typeof candidates)[0] | undefined;
    for (const candidate of candidates) {
      if (await bcrypt.compare(apiKeyHeader, candidate.keyHash)) {
        matchedKey = candidate;
        break;
      }
    }

    if (!matchedKey) {
      return reply.code(401).send({ error: 'Invalid API key' });
    }

    // 4. Get project + organization
    const [projectRow] = await db
      .select({
        id: projects.id,
        organizationId: projects.organizationId,
      })
      .from(projects)
      .where(eq(projects.id, matchedKey.projectId))
      .limit(1);

    if (!projectRow) {
      return reply.code(401).send({ error: 'Project not found' });
    }

    const [org] = await db
      .select({
        id: organizations.id,
        monthlyEventQuota: organizations.monthlyEventQuota,
      })
      .from(organizations)
      .where(eq(organizations.id, projectRow.organizationId))
      .limit(1);

    // 5. Check quota (fail-open on Redis errors)
    try {
      const currentUsage = Number((await redis.get(usageKey(projectRow.organizationId))) ?? 0);
      const quota = org?.monthlyEventQuota ?? Infinity;
      if (currentUsage >= quota) {
        return reply.code(429).send({ code: 'QUOTA_EXCEEDED', error: 'Monthly event quota exceeded' });
      }
    } catch {
      // Fail-open — Redis unavailable must not block ingestion
    }

    // 6. Parse and validate batch contents
    const batchResult = z.array(eventSchema).safeParse(rawBody.batch);
    if (!batchResult.success) {
      return reply.code(422).send({ error: 'Invalid event format', details: batchResult.error.flatten() });
    }
    const batch = batchResult.data;

    // 7. Geo enrichment
    const clientIp =
      (request.headers['cf-connecting-ip'] as string | undefined) ??
      (request.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ??
      request.ip ??
      '';
    const geo = resolveGeo(clientIp);

    // 8. Deduplicate + prepare events (Redis NX for 24h)
    const nowIso = new Date().toISOString();
    const nowCh = toChDateTime(nowIso);
    const eventsToInsert: import('./services/clickhouse').ClickHouseEvent[] = [];

    for (const event of batch) {
      const eventId = event.eventId ?? crypto.randomUUID();
      const dedupKey = `dedup:${projectRow.organizationId}:${eventId}`;
      const isNew = await redis.set(dedupKey, '1', 'EX', 86400, 'NX');
      if (!isNew) continue; // Skip already-seen event_ids

      const chEvent: import('./services/clickhouse').ClickHouseEvent = {
        organization_id: projectRow.organizationId,
        project_id: projectRow.id,
        event_id: eventId,
        event_type: event.type,
        anonymous_id: event.anonymousId ?? crypto.randomUUID(),
        properties: JSON.stringify(event.properties ?? {}),
        country_code: geo.countryCode,
        city: geo.city,
        browser: event.browser ?? '',
        browser_version: event.browserVersion ?? '',
        os: event.os ?? '',
        device_type: event.deviceType ?? 'unknown',
        referrer: event.referrer ?? '',
        url: event.url ?? '',
        received_at: nowCh,
        event_at: event.timestamp ? toChDateTime(event.timestamp) : nowCh,
      };
      if (event.userId !== undefined) chEvent.user_id = event.userId;
      if (event.sessionId !== undefined) chEvent.session_id = event.sessionId;
      eventsToInsert.push(chEvent);
    }

    // 9. Insert to ClickHouse
    if (eventsToInsert.length > 0) {
      await ch.insert('events', eventsToInsert);

      // Async usage tracking — do NOT await (must not block response)
      redis.incrby(usageKey(projectRow.organizationId), eventsToInsert.length).catch(() => {});

      // Update API key last usage timestamp (fire-and-forget)
      db.update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, matchedKey.id))
        .catch(() => {});
    }

    return reply.code(200).send({ received: eventsToInsert.length });
  });

  app.get('/health', async (_, reply) => reply.code(200).send({ ok: true }));

  return app;
}
