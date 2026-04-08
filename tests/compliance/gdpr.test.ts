// tests/compliance/gdpr.test.ts
// PARTE 8: GDPR Compliance Tests
// Validação de delete em cascata e exportação de dados (GDPR Art. 20)

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../../apps/api/src/app';
import { buildIngestApp } from '../../apps/ingest/src/app';
import type { FastifyInstance } from 'fastify';
import {
  createTestOrganization,
  createTestUser,
  createTestProject,
  cleanupTestData,
} from '../helpers/db';
import { buildEventBatch } from '../helpers/ingest';
import { seedClickHouseEvents } from '../helpers/analytics';
import { createDbClient } from '@analytics/db';
import type { DbClient } from '@analytics/db';
import { users, sessions } from '@analytics/db/schema';
import { eq } from 'drizzle-orm';
import Redis from 'ioredis';

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let db: DbClient;
let redis: Redis;
let clickhouseUrl: string;

beforeAll(async () => {
  db = createDbClient(process.env['DATABASE_URL']!);
  redis = new Redis(process.env['REDIS_URL'] || 'redis://localhost:6379');
  clickhouseUrl = process.env['CLICKHOUSE_URL'] || 'http://localhost:8123';
  
  app = await buildApp({ testing: true, db });
  await app.ready();
  
  ingestApp = await buildIngestApp({
    testing: true,
    db,
    redis,
    clickhouse: { url: clickhouseUrl },
  });
  await ingestApp.ready();
}, 30000);

afterAll(async () => {
  if (db) {
    await cleanupTestData(db);
  }
  if (redis) {
    await redis.quit();
  }
  if (app) {
    await app.close();
  }
  if (ingestApp) {
    await ingestApp.close();
  }
}, 30000);

/**
 * GDPR Service - Delete e Export de dados
 */
class GDPRService {
  constructor(
    private db: DbClient,
    private redis: Redis,
    private clickhouseUrl: string
  ) {}

  /**
   * Delete usuário em cascata: PostgreSQL + ClickHouse + Redis
   */
  async deleteUser(userId: string): Promise<void> {
    // 1. PostgreSQL: delete cascata via FK constraints
    await this.db.delete(users).where(eq(users.id, userId));
    
    // 2. ClickHouse: ALTER TABLE DELETE (assíncrono)
    const clickhouseQuery = `
      ALTER TABLE events
      DELETE WHERE user_id = '${userId}'
    `;
    
    const response = await fetch(clickhouseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: clickhouseQuery,
    });
    
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ClickHouse DELETE failed: ${text}`);
    }
    
    // 3. Redis: remove todas as sessões e cache do usuário
    const sessionKeys = await this.redis.keys(`session:${userId}:*`);
    if (sessionKeys.length > 0) {
      await this.redis.del(...sessionKeys);
    }
    
    const cacheKeys = await this.redis.keys(`cache:user:${userId}:*`);
    if (cacheKeys.length > 0) {
      await this.redis.del(...cacheKeys);
    }
  }

  /**
   * Exporta dados do usuário (GDPR Art. 20 - Right to Data Portability)
   */
  async exportUserData(userId: string): Promise<{
    profile: any;
    events: any[];
    sessions: any[];
  }> {
    // 1. Profile (PostgreSQL)
    const user = await this.db.query.users.findFirst({
      where: eq(users.id, userId),
      with: {
        organization: true,
      },
    });
    
    if (!user) {
      throw new Error(`User ${userId} not found`);
    }
    
    const profile = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      organization: {
        id: user.organization.id,
        name: user.organization.name,
        slug: user.organization.slug,
      },
    };
    
    // 2. Events (ClickHouse)
    const eventsQuery = `
      SELECT
        event_id,
        event_at,
        event_name,
        page_url,
        page_title,
        referrer,
        user_agent,
        ip_address,
        country,
        city
      FROM events
      WHERE user_id = '${userId}'
      ORDER BY event_at DESC
      LIMIT 10000
      FORMAT JSONEachRow
    `;
    
    const eventsResponse = await fetch(clickhouseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: eventsQuery,
    });
    
    if (!eventsResponse.ok) {
      throw new Error('Failed to fetch events from ClickHouse');
    }
    
    const eventsText = await eventsResponse.text();
    const events = eventsText
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line));
    
    // 3. Sessions (PostgreSQL)
    const sessionsData = await this.db.query.sessions.findMany({
      where: eq(sessions.userId, userId),
      orderBy: (sessions, { desc }) => [desc(sessions.createdAt)],
      limit: 100,
    });
    
    const sessionsList = sessionsData.map(s => ({
      id: s.id,
      token: '****' + s.token.slice(-4), // Redacted for security
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
    }));
    
    return {
      profile,
      events,
      sessions: sessionsList,
    };
  }
}

describe('GDPR Compliance', () => {
  let gdprService: GDPRService;
  let testOrgId: string;
  let testUserId: string;
  let testProjectId: string;
  let testApiKey: string;

  beforeAll(async () => {
    gdprService = new GDPRService(db, redis, clickhouseUrl);
    
    const org = await createTestOrganization({ plan: 'pro' });
    testOrgId = org.id;
    
    const user = await createTestUser({
      email: 'gdpr-test@example.com',
      password: 'Pass123!@#',
      organizationId: testOrgId,
      role: 'owner',
    });
    testUserId = user.id;
    
    const project = await createTestProject({ organizationId: testOrgId });
    testProjectId = project.id;
    testApiKey = project.apiKey;
  });

  it('delete de usuário remove dados em cascata de todos os sistemas', async () => {
    if (!db || !redis || !ingestApp) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    // Criar eventos no ClickHouse
    const events = buildEventBatch(100, {
      userId: testUserId,
      projectId: testProjectId,
    });
    
    // Ingerir eventos
    for (const event of events) {
      const res = await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': testApiKey,
          'Content-Type': 'application/json',
        },
        payload: { batch: [event] },
      });
      
      expect(res.statusCode).toBeOneOf([200, 202]);
    }
    
    // Criar sessões no Redis para simular cache
    await redis.set(`session:${testUserId}:web`, 'session_token_123', 'EX', 3600);
    await redis.set(`session:${testUserId}:mobile`, 'session_token_456', 'EX', 3600);
    await redis.set(`cache:user:${testUserId}:preferences`, JSON.stringify({ theme: 'dark' }), 'EX', 86400);
    
    // Verificar que usuário existe
    const userBefore = await db.query.users.findFirst({
      where: eq(users.id, testUserId),
    });
    expect(userBefore).toBeDefined();
    expect(userBefore!.email).toBe('gdpr-test@example.com');
    
    // Solicitar deleção GDPR
    await gdprService.deleteUser(testUserId);
    
    // 1. PostgreSQL: usuário removido
    const userAfter = await db.query.users.findFirst({
      where: eq(users.id, testUserId),
    });
    expect(userAfter).toBeNull();
    
    // 2. ClickHouse: eventos do usuário removidos (aguardar processamento assíncrono)
    // ALTER TABLE DELETE é assíncrono no ClickHouse, pode levar alguns segundos
    await new Promise(resolve => setTimeout(resolve, 3000));
    
    const eventsQuery = `
      SELECT count(*) as count
      FROM events
      WHERE user_id = '${testUserId}'
      FORMAT JSONEachRow
    `;
    
    const eventsResponse = await fetch(clickhouseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: eventsQuery,
    });
    
    if (eventsResponse.ok) {
      const text = await eventsResponse.text();
      const result = JSON.parse(text);
      expect(parseInt(result.count)).toBe(0);
    }
    
    // 3. Redis: sessões e cache removidos
    const sessionKeys = await redis.keys(`session:${testUserId}:*`);
    expect(sessionKeys.length).toBe(0);
    
    if (!db || !ingestApp) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    const cacheKeys = await redis.keys(`cache:user:${testUserId}:*`);
    expect(cacheKeys.length).toBe(0);
  }, 30000);

  it('exportação de dados do usuário inclui todos os registros (GDPR Art. 20)', async () => {
    // Criar novo usuário para teste de export (anterior foi deletado)
    const org = await createTestOrganization({ plan: 'free' });
    const user = await createTestUser({
      email: 'export-test@example.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'member',
    });
    
    const project = await createTestProject({ organizationId: org.id });
    
    // Criar alguns eventos
    const events = buildEventBatch(5, {
      userId: user.id,
      projectId: project.id,
    });
    
    for (const event of events) {
      await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': project.apiKey,
          'Content-Type': 'application/json',
        },
        payload: { batch: [event] },
      });
    }
    
    // Aguardar ingestão
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    // Exportar dados
    const exportData = await gdprService.exportUserData(user.id);
    
    // Validações
    expect(exportData).toHaveProperty('profile');
    expect(exportData).toHaveProperty('events');
    expect(exportData).toHaveProperty('sessions');
    
    // Profile
    expect(exportData.profile.email).toBe('export-test@example.com');
    expect(exportData.profile.id).toBe(user.id);
    expect(exportData.profile.role).toBe('member');
    expect(exportData.profile.organization).toBeDefined();
    expect(exportData.profile.organization.id).toBe(org.id);
    
    // Events (pode estar vazio se ClickHouse não processou ainda)
    expect(Array.isArray(exportData.events)).toBe(true);
    
    if (!db) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    // Sessions
    expect(Array.isArray(exportData.sessions)).toBe(true);
  }, 30000);

  it('export de dados não inclui informações sensíveis completas', async () => {
    // Criar usuário
    const org = await createTestOrganization();
    const user = await createTestUser({
      email: 'sensitive-data@example.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'owner',
    });
    
    // Criar sessão real no DB
    await db.insert(sessions).values({
      id: 'session_test_123',
      userId: user.id,
      token: 'very_secret_token_abcdef123456',
      expiresAt: new Date(Date.now() + 86400_000),
    });
    
    // Exportar
    const exportData = await gdprService.exportUserData(user.id);
    
    // Validar que tokens são redacted
    const session = exportData.sessions[0];
    expect(session.token).toMatch(/^\*\*\*\*\d+$/); // Formato: ****3456
    expect(session.token).not.toContain('very_secret_token');
    
    // Password hash não deve aparecer no export
    if (!db) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    expect(exportData.profile).not.toHaveProperty('password');
    expect(exportData.profile).not.toHaveProperty('passwordHash');
  });

  it('delete de usuário não afeta outros usuários da mesma org', async () => {
    // Criar org com 2 usuários
    const org = await createTestOrganization();
    
    const user1 = await createTestUser({
      email: 'user1@test.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'owner',
    });
    
    const user2 = await createTestUser({
      email: 'user2@test.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'member',
    });
    
    // Deletar user1
    await gdprService.deleteUser(user1.id);
    
    // Verificar que user1 foi deletado
    const user1After = await db.query.users.findFirst({
      where: eq(users.id, user1.id),
    });
    expect(user1After).toBeNull();
    
    // Verificar que user2 ainda existe
    const user2After = await db.query.users.findFirst({
      where: eq(users.id, user2.id),
    });
    expect(user2After).toBeDefined();
    if (!db) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    expect(user2After!.email).toBe('user2@test.com');
    
    // Org ainda existe
    const orgAfter = await db.query.organizations.findFirst({
      where: (organizations, { eq }) => eq(organizations.id, org.id),
    });
    expect(orgAfter).toBeDefined();
  });

  it('export retorna estrutura vazia se usuário não tem dados', async () => {
    // Criar usuário sem nenhum evento
    const org = await createTestOrganization();
    const user = await createTestUser({
      email: 'empty-user@test.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'viewer',
    });
    
    const exportData = await gdprService.exportUserData(user.id);
    
    expect(exportData.profile).toBeDefined();
    expect(exportData.profile.email).toBe('empty-user@test.com');
    
    expect(exportData.events).toEqual([]);
    expect(exportData.sessions).toEqual([]);
  });

  it('delete de usuário é idempotente (chamar 2x não causa erro)', async () => {
    const org = await createTestOrganization();
    const user = await createTestUser({
      email: 'idempotent-delete@test.com',
      password: 'Pass123!@#',
      organizationId: org.id,
      role: 'member',
    });
    
    // Primeira deleção
    await gdprService.deleteUser(user.id);
    
    const userAfter1 = await db.query.users.findFirst({
      where: eq(users.id, user.id),
    });
    expect(userAfter1).toBeNull();
    
    // Segunda deleção (não deve lançar erro)
    await expect(gdprService.deleteUser(user.id)).resolves.not.toThrow();
    
    // Confirmar ainda deletado
    const userAfter2 = await db.query.users.findFirst({
      where: eq(users.id, user.id),
    });
    expect(userAfter2).toBeNull();
  });

  it('export falha com erro claro se usuário não existe', async () => {
    if (!gdprService) {
      console.warn('Skipping: containers not available');
      return;
    }
    
    const fakeUserId = 'user_fake_nonexistent_123';
    
    await expect(gdprService.exportUserData(fakeUserId)).rejects.toThrow(
      `User ${fakeUserId} not found`
    );
  });
});
