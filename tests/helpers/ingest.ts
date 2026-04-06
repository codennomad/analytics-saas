import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@analytics/db';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { Redis } from 'ioredis';
import { createTestOrganization } from './db';
import { ClickHouseClient } from '../../apps/ingest/src/services/clickhouse';

type Db = NodePgDatabase<typeof schema>;

// ──────────────────────────────────────────────────
// Billing Redis key (must match apps/ingest/src/app.ts)
// ──────────────────────────────────────────────────
function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function usageKey(orgId: string): string {
  return `usage:${orgId}:${getCurrentMonth()}`;
}

// ──────────────────────────────────────────────────
// createTestProject
// ──────────────────────────────────────────────────
interface CreateTestProjectOpts {
  quota?: number;
}

interface TestProjectResult {
  apiKey: string; // raw key (e.g. "ak_live_<hex>")
  project: schema.Project;
  org: schema.Organization;
}

export async function createTestProject(
  db: Db,
  opts: CreateTestProjectOpts = {},
): Promise<TestProjectResult> {
  const org = await createTestOrganization(db);

  // Override quota if specified
  if (opts.quota !== undefined) {
    await db
      .update(schema.organizations)
      .set({ monthlyEventQuota: opts.quota })
      .where(eq(schema.organizations.id, org.id));
    org.monthlyEventQuota = opts.quota;
  }

  const slug = `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const [project] = await db
    .insert(schema.projects)
    .values({
      organizationId: org.id,
      name: `Test Project ${slug}`,
      slug,
    })
    .returning();
  if (!project) throw new Error('Failed to create test project');

  // Generate raw API key
  const rawKey = `ak_live_${crypto.randomBytes(32).toString('hex')}`;
  const keyHash = await bcrypt.hash(rawKey, 10);
  const keyPrefix = rawKey.slice(0, 10);

  await db.insert(schema.apiKeys).values({
    projectId: project.id,
    name: 'Test Key',
    keyHash,
    keyPrefix,
    isActive: true,
  });

  return { apiKey: rawKey, project, org };
}

// ──────────────────────────────────────────────────
// buildEventBatch
// ──────────────────────────────────────────────────
interface EventInput {
  type?: string;
  eventId?: string;
  userId?: string;
  anonymousId?: string;
  url?: string;
  referrer?: string;
  browser?: string;
  browserVersion?: string;
  os?: string;
  deviceType?: string;
  properties?: Record<string, unknown>;
}

export function buildEventBatch(count: number, overrides: EventInput = {}): EventInput[] {
  return Array.from({ length: count }, (_, i) => ({
    type: overrides.type ?? 'page_view',
    eventId: overrides.eventId !== undefined ? overrides.eventId : crypto.randomUUID(),
    anonymousId: overrides.anonymousId ?? crypto.randomUUID(),
    url: overrides.url ?? `https://example.com/page-${i}`,
    referrer: overrides.referrer ?? 'https://google.com',
    browser: overrides.browser ?? 'Chrome',
    browserVersion: overrides.browserVersion ?? '120',
    os: overrides.os ?? 'macOS',
    deviceType: overrides.deviceType ?? 'desktop',
    properties: overrides.properties ?? { page: `/p${i}` },
  }));
}

// ──────────────────────────────────────────────────
// Redis helpers
// ──────────────────────────────────────────────────
export async function setRedisUsage(
  redis: Redis,
  orgId: string,
  count: number,
): Promise<void> {
  await redis.set(usageKey(orgId), String(count));
}

export async function clearRedisUsage(redis: Redis, orgId: string): Promise<void> {
  await redis.del(usageKey(orgId));
}

export async function clearRedisDedup(redis: Redis, orgId: string): Promise<void> {
  const keys = await redis.keys(`dedup:${orgId}:*`);
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}

// ──────────────────────────────────────────────────
// ClickHouse helpers
// ──────────────────────────────────────────────────
export async function waitForClickHouseCount(
  ch: ClickHouseClient,
  projectId: string,
  expectedCount: number,
  timeoutMs = 10_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const count = await ch.count(projectId);
    if (count >= expectedCount) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  const actual = await ch.count(projectId);
  throw new Error(
    `Timed out waiting for ClickHouse count ${expectedCount} in project ${projectId}. Got: ${actual}`,
  );
}

// Lazy-initialized test Pool (for direct DB helpers not via ORM)
let _pool: Pool | undefined;
let _db: Db | undefined;

export function getTestDb(): Db {
  if (!_db) {
    _pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
    _db = drizzle(_pool, { schema });
  }
  return _db;
}
