import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@analytics/db';
import { hashPassword } from '../../apps/api/src/services/auth';

type Db = NodePgDatabase<typeof schema>;

interface CreateUserOpts {
  email: string;
  password: string;
  name?: string;
  role?: schema.User['role'];
  organizationId?: string;
}

interface CreateOrgOpts {
  plan?: schema.Organization['plan'];
  name?: string;
}

// Reuse pool connection across tests
let _pool: Pool | undefined;
let _db: Db | undefined;

/**
 * Gets the shared test DB instance (lazy-initialized from DATABASE_URL env var).
 */
export function getDb(): Db {
  if (!_db) {
    _pool = new Pool({ connectionString: process.env['DATABASE_URL'] });
    _db = drizzle(_pool, { schema });
  }
  return _db;
}

/**
 * Creates a test organization and returns it.
 */
export async function createTestOrganization(
  db: Db,
  opts: CreateOrgOpts = {},
): Promise<schema.Organization> {
  const slug = `test-org-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const [org] = await db
    .insert(schema.organizations)
    .values({
      slug,
      name: opts.name ?? `Test Org ${slug}`,
      plan: opts.plan ?? 'free',
      billingEmail: `billing@${slug}.test`,
    })
    .returning();
  if (!org) throw new Error('Failed to create test organization');
  return org;
}

/**
 * Creates a test user in a new or existing organization.
 * Returns the user and org.
 */
export async function createTestUser(
  db: Db,
  opts: CreateUserOpts,
): Promise<{ user: schema.User; org: schema.Organization }> {
  const org = await createTestOrganization(db);
  const passwordHash = await hashPassword(opts.password);

  const [user] = await db
    .insert(schema.users)
    .values({
      organizationId: opts.organizationId ?? org.id,
      email: opts.email,
      name: opts.name ?? 'Test User',
      passwordHash,
      role: opts.role ?? 'owner',
    })
    .returning();

  if (!user) throw new Error('Failed to create test user');
  return { user, org };
}

/**
 * Cleans up all users and organizations created in tests.
 * Call in afterEach/afterAll hooks.
 */
export async function cleanupTestData(db: Db): Promise<void> {
  // Cascade delete via FK constraints
  await db.delete(schema.sessions);
  await db.delete(schema.users);
  await db.delete(schema.organizations);
}
