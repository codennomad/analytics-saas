import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
import { organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';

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
    // This would integrate with the billing package to get current usage
    // For now, return mock data
    const org = await ctx.db.query.organizations.findFirst({
      where: eq(organizations.id, ctx.user.organizationId),
    });

    if (!org) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'Organization not found',
      });
    }

    // TODO: Integrate with actual usage tracking from billing/redis
    return {
      currentPeriodStart: new Date(new Date().setDate(1)), // First of month
      currentPeriodEnd: new Date(new Date().setMonth(new Date().getMonth() + 1, 0)), // Last of month
      eventsUsed: 0, // Placeholder
      eventsLimit: org.monthlyEventQuota,
      plan: org.plan,
    };
  }),
});
