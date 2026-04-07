/**
 * Entry point for @analytics/api package.
 * Exports AppRouter type for use in apps/web (type-safe tRPC client).
 */
export type { AppRouter } from './trpc/router';
export { appRouter } from './trpc/router';
export { buildApp } from './app';
