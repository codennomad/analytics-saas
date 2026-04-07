import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
import { organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';

export const billingRouter = router({
  /**
   * Create a Stripe Checkout Session for upgrading to Pro
   */
  createCheckoutSession: protectedProcedure
    .input(
      z.object({
        priceId: z.string(), // Stripe Price ID
        successUrl: z.string().url(),
        cancelUrl: z.string().url(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const org = await ctx.db.query.organizations.findFirst({
        where: eq(organizations.id, ctx.user.organizationId),
      });

      if (!org) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'Organization not found',
        });
      }

      // Only owner/admin can upgrade
      const canUpgrade = ['owner', 'admin', 'billing'].includes(ctx.user.role);
      if (!canUpgrade) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You do not have permission to manage billing',
        });
      }

      // For now, return mock data
      // In production, this would create a Stripe Checkout Session
      // const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      // const session = await stripe.checkout.sessions.create({
      //   customer: org.stripeCustomerId,
      //   line_items: [{ price: input.priceId, quantity: 1 }],
      //   mode: 'subscription',
      //   success_url: input.successUrl,
      //   cancel_url: input.cancelUrl,
      // });
      // return { sessionId: session.id, url: session.url };

      // Mock response for development
      return {
        sessionId: 'cs_test_mock123',
        url: 'https://checkout.stripe.com/c/pay/cs_test_mock123',
      };
    }),

  /**
   * Create a Stripe Customer Portal Session for managing subscriptions
   */
  createPortalSession: protectedProcedure
    .input(
      z.object({
        returnUrl: z.string().url(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const org = await ctx.db.query.organizations.findFirst({
        where: eq(organizations.id, ctx.user.organizationId),
      });

      if (!org || !org.stripeCustomerId) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'No Stripe customer found',
        });
      }

      // Only owner/admin/billing can access portal
      const canAccess = ['owner', 'admin', 'billing'].includes(ctx.user.role);
      if (!canAccess) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: 'You do not have permission to manage billing',
        });
      }

      // Mock response
      // const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      // const session = await stripe.billingPortal.sessions.create({
      //   customer: org.stripeCustomerId,
      //   return_url: input.returnUrl,
      // });
      // return { url: session.url };

      return {
        url: `https://billing.stripe.com/p/session/test_mock/${org.stripeCustomerId}`,
      };
    }),
});
