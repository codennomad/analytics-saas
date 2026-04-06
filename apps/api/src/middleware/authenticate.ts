import type { FastifyRequest, FastifyReply } from 'fastify';
import { verifyAccessToken } from '../services/auth';
import { UnauthorizedError } from '../errors';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    organizationId: string;
    role: string;
    sessionId: string;
  }
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const authHeader = request.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or malformed Authorization header');
  }

  const token = authHeader.slice(7);

  try {
    const payload = verifyAccessToken(token);
    request.userId = payload.userId;
    request.organizationId = payload.organizationId;
    request.role = payload.role;
    request.sessionId = payload.sessionId;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }
}
