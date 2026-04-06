import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { AuthService } from '../services/auth';
import { UnauthorizedError, ValidationError } from '../errors';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const authService = new AuthService((app as any).db);

  // POST /api/auth/login
  // Rate-limited to 5 attempts per IP (per the integration test spec)
  app.post(
    '/login',
    {
      config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const result = loginSchema.safeParse(request.body);
      if (!result.success) {
        throw new ValidationError('Invalid request body', result.error.flatten().fieldErrors);
      }

      const { email, password } = result.data;

      try {
        const tokens = await authService.login(
          email,
          password,
          request.ip,
          request.headers['user-agent'],
        );
        return reply.code(200).send(tokens);
      } catch (err) {
        if ((err as Error).message === 'INVALID_CREDENTIALS') {
          throw new UnauthorizedError('Invalid email or password');
        }
        throw err;
      }
    },
  );

  // POST /api/auth/refresh
  app.post('/refresh', async (request: FastifyRequest, reply: FastifyReply) => {
    const result = refreshSchema.safeParse(request.body);
    if (!result.success) {
      throw new ValidationError('Invalid request body');
    }

    try {
      const { accessToken } = await authService.refresh(result.data.refreshToken);
      return reply.code(200).send({ accessToken });
    } catch (err) {
      if ((err as Error).message === 'INVALID_REFRESH_TOKEN') {
        throw new UnauthorizedError('Invalid or expired refresh token');
      }
      throw err;
    }
  });

  // POST /api/auth/logout
  app.post('/logout', async (request: FastifyRequest, reply: FastifyReply) => {
    // Accept token via Authorization header OR body
    const authHeader = request.headers.authorization;
    const bodyToken = (request.body as Record<string, string>)?.['refreshToken'];

    const refreshToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7)
      : bodyToken;

    if (!refreshToken) {
      return reply.code(204).send();
    }

    await authService.logout(refreshToken);
    return reply.code(204).send();
  });
}
