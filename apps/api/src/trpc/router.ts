import { router } from './trpc';
import { authRouter } from './routers/auth';
import { analyticsRouter } from './routers/analytics';

/**
 * Root tRPC router — combines all sub-routers
 */
export const appRouter = router({
  auth: authRouter,
  analytics: analyticsRouter,
});

/**
 * Type definition for the app router.
 * This is imported by apps/web for end-to-end type safety.
 */
export type AppRouter = typeof appRouter;
