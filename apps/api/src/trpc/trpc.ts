import { initTRPC, TRPCError } from '@trpc/server';
import type { Context } from './context';

const t = initTRPC.context<Context>().create();

/**
 * Public procedure — no authentication required
 */
export const publicProcedure = t.procedure;

/**
 * Protected procedure — requires authenticated user
 */
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Authentication required' });
  }
  return next({
    ctx: {
      ...ctx,
      user: ctx.user, // Type narrowing — user is now non-null
    },
  });
});

export const router = t.router;
export const middleware = t.middleware;
