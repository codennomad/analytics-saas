import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { eq, and, isNull } from 'drizzle-orm';
import { projects, apiKeys } from '@analytics/db/schema';
import { publicProcedure, protectedProcedure, router } from '../trpc';
import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';

/**
 * Generate a secure API key with prefix 'ak_'
 * Format: ak_live_xxxxxxxxxxxxxxxxxxxx (40 chars total)
 */
function generateApiKey(): { key: string; keyHash: string; keyPrefix: string } {
  const randomPart = randomBytes(20).toString('hex'); // 40 chars
  const key = `ak_live_${randomPart}`;
  const keyHash = bcrypt.hashSync(key, 10);
  const keyPrefix = key.slice(0, 10); // 'ak_live_xx'
  
  return { key, keyHash, keyPrefix };
}

/**
 * Projects router — CRUD operations for projects and API keys
 */
export const projectsRouter = router({
  /**
   * List all projects for the authenticated user's organization
   */
  list: protectedProcedure.query(async ({ ctx }) => {
    const userProjects = await ctx.db.query.projects.findMany({
      where: and(
        eq(projects.organizationId, ctx.user.organizationId),
        isNull(projects.deletedAt)
      ),
      orderBy: (projects, { desc }) => [desc(projects.createdAt)],
    });

    // Get API keys count for each project
    const projectsWithKeys = await Promise.all(
      userProjects.map(async (p) => {
        const keys = await ctx.db.query.apiKeys.findMany({
          where: and(
            eq(apiKeys.projectId, p.id),
            isNull(apiKeys.revokedAt)
          ),
        });

        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          allowedOrigins: p.allowedOrigins,
          createdAt: p.createdAt,
          activeApiKeysCount: keys.filter((k) => k.isActive).length,
        };
      })
    );

    return projectsWithKeys;
  }),

  /**
   * Get a single project by ID
   */
  get: protectedProcedure
    .input(z.object({ projectId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
          isNull(projects.deletedAt)
        ),
      });

      if (!project) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found',
        });
      }

      // Get API keys separately
      const keys = await ctx.db.query.apiKeys.findMany({
        where: and(
          eq(apiKeys.projectId, input.projectId),
          isNull(apiKeys.revokedAt)
        ),
      });

      return {
        id: project.id,
        name: project.name,
        slug: project.slug,
        description: project.description,
        allowedOrigins: project.allowedOrigins,
        createdAt: project.createdAt,
        apiKeys: keys.map((k) => ({
          id: k.id,
          name: k.name,
          keyPrefix: k.keyPrefix,
          isActive: k.isActive,
          lastUsedAt: k.lastUsedAt,
          expiresAt: k.expiresAt,
          createdAt: k.createdAt,
        })),
      };
    }),

  /**
   * Create a new project
   */
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255),
        description: z.string().optional(),
        allowedOrigins: z.array(z.string().url()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const slug = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 63);

      // Check if slug already exists in organization
      const existing = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.organizationId, ctx.user.organizationId),
          eq(projects.slug, slug),
          isNull(projects.deletedAt)
        ),
      });

      if (existing) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'A project with this name already exists',
        });
      }

      const [project] = await ctx.db
        .insert(projects)
        .values({
          name: input.name,
          slug,
          description: input.description || null,
          allowedOrigins: input.allowedOrigins || [],
          organizationId: ctx.user.organizationId,
        })
        .returning();

      if (!project) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to create project',
        });
      }

      // Generate initial API key
      const { key, keyHash, keyPrefix } = generateApiKey();

      await ctx.db.insert(apiKeys).values({
        projectId: project.id,
        name: 'Default',
        keyHash,
        keyPrefix,
        isActive: true,
      });

      return {
        project: {
          id: project.id,
          name: project.name,
          slug: project.slug,
        },
        apiKey: key, // Return the plain key only once
      };
    }),

  /**
   * Update a project
   */
  update: protectedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        name: z.string().min(1).max(255).optional(),
        description: z.string().optional(),
        allowedOrigins: z.array(z.string().url()).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Verify ownership
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
          isNull(projects.deletedAt)
        ),
      });

      if (!project) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found',
        });
      }

      const updates: any = { updatedAt: new Date() };

      if (input.name !== undefined) {
        updates.name = input.name;
        updates.slug = input.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 63);
      }

      if (input.description !== undefined) {
        updates.description = input.description;
      }

      if (input.allowedOrigins !== undefined) {
        updates.allowedOrigins = input.allowedOrigins;
      }

      const [updated] = await ctx.db
        .update(projects)
        .set(updates)
        .where(eq(projects.id, input.projectId))
        .returning();

      return {
        id: updated!.id,
        name: updated!.name,
        slug: updated!.slug,
        description: updated!.description,
        allowedOrigins: updated!.allowedOrigins,
      };
    }),

  /**
   * Soft delete a project
   */
  delete: protectedProcedure
    .input(z.object({ projectId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      // Verify ownership
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
          isNull(projects.deletedAt)
        ),
      });

      if (!project) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found',
        });
      }

      await ctx.db
        .update(projects)
        .set({ deletedAt: new Date() })
        .where(eq(projects.id, input.projectId));

      return { success: true };
    }),

  /**
   * Generate a new API key for a project
   */
  createApiKey: protectedProcedure
    .input(
      z.object({
        projectId: z.string().uuid(),
        name: z.string().min(1).max(100).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      // Verify ownership
      const project = await ctx.db.query.projects.findFirst({
        where: and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, ctx.user.organizationId),
          isNull(projects.deletedAt)
        ),
      });

      if (!project) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Project not found',
        });
      }

      const { key, keyHash, keyPrefix } = generateApiKey();

      const [apiKey] = await ctx.db
        .insert(apiKeys)
        .values({
          projectId: input.projectId,
          name: input.name || 'API Key',
          keyHash,
          keyPrefix,
          isActive: true,
        })
        .returning();

      return {
        apiKey: {
          id: apiKey!.id,
          name: apiKey!.name,
          keyPrefix: apiKey!.keyPrefix,
          createdAt: apiKey!.createdAt,
        },
        key, // Return plain key only once
      };
    }),

  /**
   * Revoke an API key
   */
  revokeApiKey: protectedProcedure
    .input(z.object({ apiKeyId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      // Get API key
      const apiKey = await ctx.db.query.apiKeys.findFirst({
        where: eq(apiKeys.id, input.apiKeyId),
      });

      if (!apiKey) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'API key not found',
        });
      }

      // Get project to verify ownership
      const project = await ctx.db.query.projects.findFirst({
        where: eq(projects.id, apiKey.projectId),
      });

      if (!project || project.organizationId !== ctx.user.organizationId) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'API key not found',
        });
      }

      await ctx.db
        .update(apiKeys)
        .set({ revokedAt: new Date(), isActive: false })
        .where(eq(apiKeys.id, input.apiKeyId));

      return { success: true };
    }),
});
