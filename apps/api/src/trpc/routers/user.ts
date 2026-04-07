import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { protectedProcedure, router } from '../trpc';
import { users } from '@analytics/db';
import { eq } from 'drizzle-orm';
import argon2 from 'argon2';

export const userRouter = router({
  /**
   * Get current user profile (same as auth.me but focused on profile)
   */
  profile: protectedProcedure.query(async ({ ctx }) => {
    return ctx.user;
  }),

  /**
   * Update user profile
   */
  updateProfile: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255).optional(),
        email: z.string().email().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const updateData: Record<string, unknown> = {
        updatedAt: new Date(),
      };

      if (input.name) updateData.name = input.name;
      
      // If email is being changed, check if it's already in use
      if (input.email) {
        // First, fetch current user to compare emails
        const currentUser = await ctx.db.query.users.findFirst({
          where: eq(users.id, ctx.user.userId),
        });

        if (!currentUser) {
          throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'User not found',
          });
        }

        // Only check for conflicts if email is actually changing
        if (input.email !== currentUser.email) {
          const existing = await ctx.db.query.users.findFirst({
            where: eq(users.email, input.email),
          });

          if (existing) {
            throw new TRPCError({
              code: 'CONFLICT',
              message: 'Email already in use',
            });
          }

          updateData.email = input.email;
          // In production, should set emailVerifiedAt to null and send verification email
        }
      }

      const [updated] = await ctx.db
        .update(users)
        .set(updateData)
        .where(eq(users.id, ctx.user.userId))
        .returning();

      if (!updated) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to update profile',
        });
      }

      return updated;
    }),

  /**
   * Change password
   */
  changePassword: protectedProcedure
    .input(
      z.object({
        currentPassword: z.string().min(8),
        newPassword: z.string().min(8),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch user with password hash
      const user = await ctx.db.query.users.findFirst({
        where: eq(users.id, ctx.user.userId),
      });

      if (!user) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'User not found',
        });
      }

      // Verify current password
      const isValid = await argon2.verify(user.passwordHash, input.currentPassword);
      if (!isValid) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: 'Current password is incorrect',
        });
      }

      // Hash new password
      const newPasswordHash = await argon2.hash(input.newPassword);

      // Update password
      await ctx.db
        .update(users)
        .set({
          passwordHash: newPasswordHash,
          updatedAt: new Date(),
        })
        .where(eq(users.id, ctx.user.userId));

      return { success: true };
    }),
});
