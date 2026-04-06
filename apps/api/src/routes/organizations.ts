import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';
import { authenticate } from '../middleware/authenticate';
import { requirePermission, type RequestWithUser } from '@analytics/rbac';
import { NotFoundError, ValidationError } from '../errors';

const updateOrgSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  slug: z.string().min(2).max(50).regex(/^[a-z0-9-]+$/).optional(),
});

function toRbacCtx(request: FastifyRequest): RequestWithUser {
  return {
    user: {
      role: request.role as import('@analytics/rbac').Role,
      userId: request.userId,
      organizationId: request.organizationId,
    },
  };
}

export async function organizationRoutes(app: FastifyInstance): Promise<void> {
  const db = (app as any).db as import('@analytics/db').DbClient;

  // GET /api/organizations (current org from JWT)
  app.get(
    '/organizations',
    { preHandler: [authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      await requirePermission('analytics:read')(toRbacCtx(request));

      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, request.organizationId))
        .limit(1);

      if (!org) throw new NotFoundError('Organization not found');

      return reply.code(200).send(org);
    },
  );

  // PATCH /api/organizations
  app.patch(
    '/organizations',
    { preHandler: [authenticate] },
    async (request: FastifyRequest, reply: FastifyReply) => {
      await requirePermission('settings:manage')(toRbacCtx(request));

      const result = updateOrgSchema.safeParse(request.body);
      if (!result.success) {
        throw new ValidationError('Invalid request body', result.error.flatten().fieldErrors);
      }

      const [updated] = await db
        .update(organizations)
        .set({ ...result.data, updatedAt: new Date() })
        .where(eq(organizations.id, request.organizationId))
        .returning();

      if (!updated) throw new NotFoundError('Organization not found');

      return reply.code(200).send(updated);
    },
  );
}
