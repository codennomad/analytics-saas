import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { sessions } from '@analytics/db';
import { buildApp } from '../../../apps/api/src/app';
import { getDb, createTestUser, cleanupTestData } from '../../helpers/db';
import type { FastifyInstance } from 'fastify';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from '@analytics/db';

let app: FastifyInstance;
let db: NodePgDatabase<typeof schema>;

beforeEach(async () => {
  db = getDb();
  app = await buildApp({ testing: true, db: db as any });
  await app.ready();
});

afterEach(async () => {
  await app.close();
  await cleanupTestData(db);
});

describe('POST /api/auth/login', () => {
  it('200 com tokens válidos para credenciais corretas', async () => {
    const { user } = await createTestUser(db, {
      email: 'valid@test.com',
      password: 'Secure123!@#',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'valid@test.com', password: 'Secure123!@#' },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);

    // JWT format: header.payload.signature
    expect(body.accessToken).toMatch(/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/);
    expect(body.refreshToken).toBeTruthy();

    // Session deve ter sido criada no banco
    const session = await db.query.sessions.findFirst({
      where: eq(sessions.userId, user.id),
    });
    expect(session).toBeTruthy();
  });

  it('401 com credenciais incorretas', async () => {
    await createTestUser(db, { email: 'real@test.com', password: 'CorrectPassword1!' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'real@test.com', password: 'WrongPassword' },
    });

    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body).message).toBe('Invalid email or password');
  });

  it('401 para email inexistente — mesmo tempo resposta (anti-timing-attack)', async () => {
    await createTestUser(db, { email: 'real@test.com', password: 'SomePass1!' });

    const t0 = Date.now();
    const r1 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'real@test.com', password: 'wrong' },
    });
    const t1 = Date.now();

    const r2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'ghost@test.com', password: 'any' },
    });
    const t2 = Date.now();

    expect(r1.statusCode).toBe(401);
    expect(r2.statusCode).toBe(401);
    // Ambos retornam a mesma mensagem (não vazam "user not found" vs "wrong password")
    expect(JSON.parse(r1.body).message).toBe(JSON.parse(r2.body).message);
    // Diferença de tempo deve ser pequena (argon2 garante tempo constante)
    expect(Math.abs((t1 - t0) - (t2 - t1))).toBeLessThan(300);
  });

  it('422 para payload inválido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'not-an-email', password: '' },
    });
    expect(res.statusCode).toBe(422);
  });
});

describe('POST /api/auth/refresh', () => {
  it('200 — refresh token gera novo access token válido', async () => {
    await createTestUser(db, { email: 'refresh@test.com', password: 'Pass123!@#' });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'refresh@test.com', password: 'Pass123!@#' },
    });
    const { refreshToken } = JSON.parse(loginRes.body);

    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken },
    });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).accessToken).toMatch(
      /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/,
    );
  });

  it('401 para refresh token inválido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken: 'completelyfaketoken' },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  it('refresh token invalidado após logout (one-time use)', async () => {
    await createTestUser(db, { email: 'logout@test.com', password: 'Pass123!@#' });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'logout@test.com', password: 'Pass123!@#' },
    });
    const { refreshToken } = JSON.parse(loginRes.body);

    // Logout via Authorization header (as per test spec)
    await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { Authorization: `Bearer ${refreshToken}` },
    });

    // Tentar usar o mesmo refresh token após logout deve falhar
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken },
    });

    expect(refreshRes.statusCode).toBe(401);
  });

  it('204 em logout mesmo sem token (idempotente)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(res.statusCode).toBe(204);
  });
});
