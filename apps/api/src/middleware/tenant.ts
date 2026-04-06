import type { FastifyRequest, FastifyReply } from 'fastify';
import type { DbClient } from '@analytics/db';
import { organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';

/**
 * Tenant middleware — sets `app.current_org_id` on the PostgreSQL connection
 * so that RLS policies on the schema are enforced.
 * Requires `request.organizationId` to be set by the authenticate middleware first.
 */
export function createTenantMiddleware(db: DbClient) {
  return async function tenantMiddleware(
    request: FastifyRequest,
    _reply: FastifyReply,
  ): Promise<void> {
    const orgId = request.organizationId;
    if (!orgId) return;

    // Set the RLS context variable for the duration of this transaction
    await db.execute(`SET LOCAL app.current_org_id = '${orgId}'`);

    // Lightweight existence check — ensures tenant is still active
    const [org] = await db
      .select({ id: organizations.id, plan: organizations.plan })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);

    if (!org) {
      throw new Error('ORGANIZATION_NOT_FOUND');
    }

    // Attach org info to request for downstream handlers
    (request as FastifyRequest & { org: typeof org }).org = org;
  };
}
