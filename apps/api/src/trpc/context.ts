import type { inferAsyncReturnType } from '@trpc/server';
import type { CreateFastifyContextOptions } from '@trpc/server/adapters/fastify';
import type { DbClient } from '@analytics/db';
import type { RedisClient } from '@analytics/billing';
import { verifyAccessToken, type JwtPayload } from '../services/auth';

interface CreateContextOptions {
  db: DbClient;
  redis?: RedisClient;
}

/**
 * Creates tRPC context for each request.
 * Extracts user info from JWT bearer token if provided.
 */
export function createContext(opts: CreateContextOptions) {
  return async ({ req }: CreateFastifyContextOptions) => {
    // Extract user from Authorization header (if present)
    let user: JwtPayload | null = null;

    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      try {
        user = verifyAccessToken(token);
      } catch {
        // Invalid/expired token — proceed as unauthenticated
        user = null;
      }
    }

    return {
      db: opts.db,
      redis: opts.redis,
      user,
      req,
    };
  };
}

export type Context = inferAsyncReturnType<ReturnType<typeof createContext>>;
