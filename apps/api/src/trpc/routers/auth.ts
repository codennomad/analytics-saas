import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { publicProcedure, router } from '../trpc';
import { AuthService, hashPassword } from '../../services/auth';
import { users, organizations } from '@analytics/db';
import { eq } from 'drizzle-orm';

export const authRouter = router({
  /**
   * Login mutation — authenticates user and returns tokens
   */
  login: publicProcedure
    .input(
      z.object({
        email: z.string().email(),
        password: z.string().min(8),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const authService = new AuthService(ctx.db);

      try {
        const tokens = await authService.login(
          input.email,
          input.password,
          ctx.req.ip,
          ctx.req.headers['user-agent'],
        );

        // Fetch user info for response
        const user = await ctx.db.query.users.findFirst({
          where: eq(users.email, input.email),
        });

        if (!user) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'User not found after login',
          });
        }

        return {
          ...tokens,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            organizationId: user.organizationId,
            role: user.role,
          },
        };
      } catch (error) {
        if (error instanceof Error && error.message === 'INVALID_CREDENTIALS') {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'Invalid email or password',
          });
        }
        throw error;
      }
    }),

  /**
   * Signup mutation — creates new user and organization
   */
  signup: publicProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255),
        email: z.string().email(),
        password: z.string().min(8),
        organizationName: z.string().min(1).max(255).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Check if email already exists
      const existing = await ctx.db.query.users.findFirst({
        where: eq(users.email, input.email),
      });

      if (existing) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Email already registered',
        });
      }

      const passwordHash = await hashPassword(input.password);
      const orgName = input.organizationName || `${input.name}'s Organization`;
      
      // Generate slug from organization name
      const slug = orgName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 63);

      // Create organization
      const [org] = await ctx.db
        .insert(organizations)
        .values({
          name: orgName,
          slug,
          billingEmail: input.email,
        })
        .returning({ id: organizations.id });

      if (!org) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to create organization',
        });
      }

      // Create user (owner)
      const [user] = await ctx.db
        .insert(users)
        .values({
          name: input.name,
          email: input.email,
          passwordHash,
          organizationId: org.id,
          role: 'owner',
        })
        .returning({
          id: users.id,
          name: users.name,
          email: users.email,
          organizationId: users.organizationId,
          role: users.role,
        });

      if (!user) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to create user',
        });
      }

      // Auto-login
      const authService = new AuthService(ctx.db);
      const tokens = await authService.login(
        input.email,
        input.password,
        ctx.req.ip,
        ctx.req.headers['user-agent'],
      );

      return {
        ...tokens,
        user,
      };
    }),

  /**
   * Logout mutation — revokes refresh token
   */
  logout: publicProcedure
    .input(
      z.object({
        refreshToken: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const authService = new AuthService(ctx.db);
      await authService.logout(input.refreshToken);
      return { success: true };
    }),

  /**
   * Refresh mutation — exchanges refresh token for new access token
   */
  refresh: publicProcedure
    .input(
      z.object({
        refreshToken: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const authService = new AuthService(ctx.db);

      try {
        const result = await authService.refresh(input.refreshToken);
        return result;
      } catch (error) {
        if (error instanceof Error && error.message === 'INVALID_REFRESH_TOKEN') {
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'Invalid or expired refresh token',
          });
        }
        throw error;
      }
    }),

  /**
   * Me query — returns current authenticated user
   */
  me: publicProcedure.query(async ({ ctx }) => {
    if (!ctx.user) {
      throw new TRPCError({
        code: 'UNAUTHORIZED',
        message: 'Not authenticated',
      });
    }

    const user = await ctx.db.query.users.findFirst({
      where: eq(users.id, ctx.user.userId),
    });

    if (!user) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'User not found',
      });
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      organizationId: user.organizationId,
      role: user.role,
    };
  }),
});
