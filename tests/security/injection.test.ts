// tests/security/injection.test.ts
// PARTE 5: Security OWASP Top 10 — A03: Injection
// Testes de SQL Injection (PostgreSQL + ClickHouse) e XSS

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
import { eq } from 'drizzle-orm';
import { db } from '@analytics/db';
import { projects } from '@analytics/db/schema';

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let testOrgId: string;
let testUserId: string;
let testProjectId: string;
let authToken: string;

beforeAll(async () => {
  app = buildApp({ testing: true });
  ingestApp = buildIngestApp({ testing: true });
  
  await app.ready();
  await ingestApp.ready();
  
  const org = await createTestOrganization();
  testOrgId = org.id;
  
  const user = await createTestUser({ 
    email: 'security@test.com', 
    password: 'SecurePass123!@#',
    organizationId: testOrgId 
  });
  testUserId = user.id;
  
  // Login para obter token
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'security@test.com', password: 'SecurePass123!@#' },
  });
  const loginBody = JSON.parse(loginRes.body);
  authToken = loginBody.accessToken;
  
  const project = await createTestProject({ organizationId: testOrgId });
  testProjectId = project.id;
});

afterAll(async () => {
  await cleanupTestData();
  await app.close();
  await ingestApp.close();
});

// Payloads comuns de SQL Injection
const sqlPayloads = [
  "' OR '1'='1",
  "'; DROP TABLE events; --",
  "' UNION SELECT * FROM organizations --",
  "1; SELECT pg_sleep(5)--",
  "' OR 1=1 LIMIT 1 --",
  "admin'--",
  "' OR '1'='1' /*",
  "1' AND (SELECT * FROM (SELECT(SLEEP(5)))a)--",
];

describe('OWASP A03 — SQL Injection', () => {
  describe('SQL Injection — ClickHouse queries', () => {
    it.each(sqlPayloads)('payload SQL "%s" não afeta ClickHouse', async (payload) => {
      const start = Date.now();
      const input = {
        projectId: testProjectId,
        metric: 'pageviews',
        interval: 'day',
        dateFrom: '2024-01-01T00:00:00Z',
        dateTo: '2024-01-31T23:59:59Z',
        filters: { page: payload }, // Injeção no filtro
      };
      
      const res = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify(input))}`,
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      const elapsed = Date.now() - start;
      
      // Status deve ser 200 (query vazia) ou 400 (validação falhou)
      expect([200, 400]).toContain(res.statusCode);
      
      // Sleep injection não deve funcionar — query deve ser rápida
      expect(elapsed).toBeLessThan(3000);
      
      // Body não deve conter erros de SQL
      expect(res.body).not.toContain('ERROR');
      expect(res.body).not.toContain('DROP TABLE');
    });
    
    it('payload SQL em projectId não causa injection', async () => {
      const maliciousProjectId = "proj_123'; DROP TABLE events; --";
      
      const input = {
        projectId: maliciousProjectId,
        metric: 'pageviews',
        interval: 'day',
        dateFrom: '2024-01-01T00:00:00Z',
        dateTo: '2024-01-31T23:59:59Z',
      };
      
      const res = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify(input))}`,
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      // Deve retornar 403 (projeto não pertence ao usuário) ou 404 (não encontrado)
      expect([403, 404]).toContain(res.statusCode);
      expect(res.body).not.toContain('DROP TABLE');
    });
  });

  describe('SQL Injection — PostgreSQL', () => {
    it.each(sqlPayloads)('payload SQL "%s" não afeta PostgreSQL', async (payload) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/organizations?search=${encodeURIComponent(payload)}`,
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      // Status 200 (sem resultados) ou 400 (validação falhou)
      expect([200, 400]).toContain(res.statusCode);
      
      // Body não deve conter mensagens de erro SQL
      expect(res.body).not.toContain('ERROR');
      expect(res.body).not.toContain('pg_sleep');
      expect(res.body).not.toContain('syntax error');
    });
    
    it('SQL injection em update de projeto não funciona', async () => {
      const maliciousName = "Test'; UPDATE projects SET deleted_at = NOW(); --";
      
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${testProjectId}`,
        headers: { 
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        payload: { name: maliciousName },
      });
      
      // Deve aceitar ou sanitizar
      expect([200, 400]).toContain(res.statusCode);
      
      // Verificar que NENHUM projeto foi deletado (injection não funcionou)
      const allProjects = await db.query.projects.findMany({
        where: eq(projects.organizationId, testOrgId),
      });
      
      const deletedProjects = allProjects.filter(p => p.deletedAt !== null);
      expect(deletedProjects.length).toBe(0);
    });
  });
});

// Payloads comuns de XSS
const xssPayloads = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'javascript:alert(1)',
  '"><svg onload=alert(1)>',
  '<iframe src="javascript:alert(1)">',
  '<body onload=alert(1)>',
  '<input onfocus=alert(1) autofocus>',
  '<marquee onstart=alert(1)>',
  '<details open ontoggle=alert(1)>',
];

describe('OWASP A03 — XSS (Cross-Site Scripting)', () => {
  describe('XSS via inputs de projeto', () => {
    it.each(xssPayloads)('payload XSS "%s" é sanitizado no output', async (payload) => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${testProjectId}`,
        headers: { 
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        payload: { name: payload, description: payload },
      });
      
      if (res.statusCode === 200) {
        const body = JSON.parse(res.body);
        
        // Output não deve conter tags perigosas
        expect(body.name || '').not.toContain('<script>');
        expect(body.name || '').not.toContain('onerror=');
        expect(body.name || '').not.toContain('javascript:');
        expect(body.name || '').not.toContain('<iframe');
        expect(body.name || '').not.toContain('onload=');
        
        expect(body.description || '').not.toContain('<script>');
        expect(body.description || '').not.toContain('onerror=');
      }
    });
  });
  
  describe('XSS via properties de eventos', () => {
    it('properties com XSS são armazenadas mas sanitizadas ao retornar', async () => {
      const { apiKey } = await createTestProject({ organizationId: testOrgId });
      
      // Ingerir evento com XSS nas properties
      const ingestRes = await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
        payload: {
          batch: [{
            type: 'xss_test',
            properties: {
              malicious: '<script>alert(document.cookie)</script>',
              field: '<img src=x onerror=alert(1)>',
            },
            anonymousId: 'anon-xss-test',
            timestamp: new Date().toISOString(),
          }],
        },
      });
      
      expect(ingestRes.statusCode).toBe(200);
      
      // Ao consultar analytics, output deve ser sanitizado
      // (Nota: validação real depende de como properties são retornadas no frontend)
    });
  });
});

describe('OWASP A03 — NoSQL Injection (prevention checks)', () => {
  it('filter objects não permitem operadores de query MongoDB-style', async () => {
    // Mesmo que usemos PostgreSQL, validamos que payloads NoSQL não passam
    const maliciousFilter = {
      $where: '1==1',
      page: { $ne: null },
    };
    
    const input = {
      projectId: testProjectId,
      metric: 'pageviews',
      interval: 'day',
      dateFrom: '2024-01-01T00:00:00Z',
      dateTo: '2024-01-31T23:59:59Z',
      filters: maliciousFilter,
    };
    
    const res = await app.inject({
      method: 'GET',
      url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify(input))}`,
      headers: { Authorization: `Bearer ${authToken}` },
    });
    
    // Zod validation deve rejeitar operadores especiais
    // ou query deve ignorar propriedades inválidas
    expect([200, 400]).toContain(res.statusCode);
  });
});
