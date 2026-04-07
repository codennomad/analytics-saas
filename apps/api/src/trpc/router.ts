import { router } from './trpc';
import { authRouter } from './routers/auth';
import { analyticsRouter } from './routers/analytics';
import { projectsRouter } from './routers/projects';
import { organizationsRouter } from './routers/organizations';
import { userRouter } from './routers/user';
import { billingRouter } from './routers/billing';

/**
 * Root tRPC router — combines all sub-routers
 */
export const appRouter = router({
  auth: authRouter,
  analytics: analyticsRouter,
  projects: projectsRouter,
  organizations: organizationsRouter,
  user: userRouter,
  billing: billingRouter,
});

/**
 * Type definition for the app router.
 * This is imported by apps/web for end-to-end type safety.
 */
export type AppRouter = typeof appRouter;
