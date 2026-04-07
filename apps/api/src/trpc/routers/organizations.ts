import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
import { organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';
import { usageKey } from '@analytics/billing';

export const organizationsRouter = router({
  /**
   * Get current organization
   */
  get: protectedProcedure.query(async ({ ctx }) => {
    const org = await ctx.db.query.organizations.findFirst({
      where: eq(organizations.id, ctx.user.organizationId),
    });

    if (!org || org.deletedAt !== null) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Organization not found',
      });
    }

    return org;
  }),

  /**
   * Update organization
   */
  update: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255).optional(),
        billingEmail: z.string().email().optional(),
        settings: z
          .object({
            allowedDomains: z.array(z.string()).optional(),
            notificationEmail: z.string().email().optional(),
            webhookUrl: z.string().url().optional(),
            timezone: z.string().optional(),
          })
          .optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Check if user has permission to update organization
      const canUpdate = ['owner', 'admin'].includes(ctx.user.role);
      if (!canUpdate) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You do not have permission to update the organization',
        });
      }

      const updateData: Record<string, unknown> = {
        updatedAt: new Date(),
      };

      if (input.name) updateData.name = input.name;
      if (input.billingEmail) updateData.billingEmail = input.billingEmail;
      if (input.settings) {
        // Merge with existing settings
        const org = await ctx.db.query.organizations.findFirst({
          where: eq(organizations.id, ctx.user.organizationId),
        });
        updateData.settings = { ...(org?.settings || {}), ...input.settings };
      }

      const [updated] = await ctx.db
        .update(organizations)
        .set(updateData)
        .where(eq(organizations.id, ctx.user.organizationId))
        .returning();

      if (!updated) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to update organization',
        });
      }

      return updated;
    }),

  /**
   * Get organization usage stats
   */
  usage: protectedProcedure.query(async ({ ctx }) => {
    const org = await ctx.db.query.organizations.findFirst({
      where: eq(organizations.id, ctx.user.organizationId),
    });

    if (!org) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Organization not found',
      });
    }

    // Get current usage from Redis (if available)
    let eventsUsed = 0;
    if (ctx.redis) {
      try {
        const usage = await ctx.redis.get<number>(usageKey(org.id));
        eventsUsed = usage ?? 0;
      } catch {
        // Fail-open: Redis unavailable doesn't block dashboard
        eventsUsed = 0;
      }
    }

    // Calculate current billing period (monthly)
    const now = new Date();
    const currentPeriodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentPeriodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    return {
      currentPeriodStart,
      currentPeriodEnd,
      eventsUsed,
      eventsLimit: org.monthlyEventQuota,
      plan: org.plan,
    };
  }),
});
