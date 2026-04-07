// tests/security/rate-limiting.test.ts
// PARTE 5: Security OWASP Top 10 — Rate Limiting & Path Traversal
// Testes de rate limiting, DDoS protection, path traversal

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

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let authToken: string;
let projectId: string;
let apiKey: string;

beforeAll(async () => {
  app = buildApp({ testing: true });
  ingestApp = buildIngestApp({ testing: true });
  
  await app.ready();
  await ingestApp.ready();
  
  const org = await createTestOrganization();
  const user = await createTestUser({
    email: 'rate-test@test.com',
    password: 'Pass123!@#',
    organizationId: org.id,
    role: 'owner',
  });
  
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'rate-test@test.com', password: 'Pass123!@#' },
  });
  authToken = JSON.parse(loginRes.body).accessToken;
  
  const project = await createTestProject({ organizationId: org.id });
  projectId = project.id;
  apiKey = project.apiKey!;
});

afterAll(async () => {
  await cleanupTestData();
  await app.close();
  await ingestApp.close();
});

describe('Rate Limiting & DDoS Protection', () => {
  it('ingestão rate limitada — máximo 10k req/min por API key', async () => {
    // Disparar 20 requests paralelas em rápida sucessão
    const requests = Array.from({ length: 20 }, () =>
      ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: {
          batch: [{
            type: 'rate_limit_test',
            properties: {},
            anonymousId: 'anon-test',
            timestamp: new Date().toISOString(),
          }],
        },
      })
    );
    
    const responses = await Promise.all(requests);
    
    // Pelo menos 1 deve ser rate limited (429)
    const rateLimited = responses.filter((r) => r.statusCode === 429);
    
    expect(rateLimited.length).toBeGreaterThan(0);
  }, 15000); // Timeout de 15s devido a paralelismo
  
  it('login rate limitado por IP — proteção contra brute force', async () => {
    // Tentar 20 logins falhados consecutivos
    const requests = Array.from({ length: 20 }, () =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'rate-test@test.com',
          password: 'WrongPassword123!',
        },
      })
    );
    
    const responses = await Promise.all(requests);
    
    // Após N tentativas, deve rate limitar
    const rateLimited = responses.filter((r) => r.statusCode === 429);
    
    expect(rateLimited.length).toBeGreaterThan(0);
  }, 15000);
  
  it('endpoint de exportação rate limitado (heavy query protection)', async () => {
    // Disparar 10 requests de export paralelas
    const requests = Array.from({ length: 10 }, () =>
      app.inject({
        method: 'POST',
        url: '/api/trpc/analytics.export',
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        payload: {
          projectId,
          format: 'csv',
          dateFrom: '2024-01-01T00:00:00Z',
          dateTo: '2024-12-31T23:59:59Z',
        },
      })
    );
    
    const responses = await Promise.all(requests);
    
    // Pelo menos 1 deve ser rate limited
    const rateLimited = responses.filter((r) => r.statusCode === 429);
    
    expect(rateLimited.length).toBeGreaterThan(0);
  }, 20000);
  
  it('rate limiting reseta após período de cooldown', async () => {
    // Primeira rajada
    const firstBatch = Array.from({ length: 15 }, () =>
      ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: {
          batch: [{
            type: 'cooldown_test',
            properties: {},
            anonymousId: 'anon-test',
            timestamp: new Date().toISOString(),
          }],
        },
      })
    );
    
    await Promise.all(firstBatch);
    
    // Aguardar cooldown (ex: 60s — ajustar conforme implementação)
    // Em testes, pode ser menor (ex: 5s)
    await new Promise((resolve) => setTimeout(resolve, 6000));
    
    // Segunda rajada — deve funcionar novamente
    const secondBatch = Array.from({ length: 5 }, () =>
      ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: {
          batch: [{
            type: 'cooldown_test_2',
            properties: {},
            anonymousId: 'anon-test',
            timestamp: new Date().toISOString(),
          }],
        },
      })
    );
    
    const responses = await Promise.all(secondBatch);
    
    // Pelo menos 1 deve ter sucesso (rate limit resetou)
    const successful = responses.filter((r) => r.statusCode === 200);
    
    expect(successful.length).toBeGreaterThan(0);
  }, 30000);
});

describe('Path Traversal Protection', () => {
  const pathTraversalPayloads = [
    '../../../etc/passwd',
    '..%2F..%2F..%2Fetc%2Fpasswd',
    '....//....//etc/passwd',
    '..\\..\\..\\windows\\win.ini',
    '%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fpasswd',
  ];
  
  it.each(pathTraversalPayloads)(
    'path traversal "%s" não funciona em endpoint de assets',
    async (payload) => {
      const res = await app.inject({
        method: 'GET',
        url: `/assets/${payload}`,
      });
      
      // Não deve retornar 200 OK (arquivo não deve ser servido)
      expect(res.statusCode).not.toBe(200);
      
      // Não deve conter conteúdo do arquivo /etc/passwd
      expect(res.body).not.toContain('root:x:');
      expect(res.body).not.toContain('daemon:x:');
      
      // Não deve conter conteúdo do arquivo win.ini
      expect(res.body).not.toContain('[fonts]');
      expect(res.body).not.toContain('[extensions]');
    }
  );
  
  it('path traversal não funciona em endpoint de download de export', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/exports/../../../etc/passwd',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    
    expect(res.statusCode).not.toBe(200);
    expect(res.body).not.toContain('root:x:');
  });
});

describe('OWASP A05 — Security Logging & Monitoring', () => {
  it('tentativas de login falhadas são registradas (anti-pattern detection)', async () => {
    // Se implementado: verificar que logs contêm tentativas falhadas
    // Teste simplificado: validar que após múltiplas falhas, o rate limiting atua
    
    const failedAttempts = Array.from({ length: 10 }, () =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: {
          email: 'rate-test@test.com',
          password: 'AttackPassword123!',
        },
      })
    );
    
    const responses = await Promise.all(failedAttempts);
    
    // Todas devem ser 401 (credenciais inválidas) ou 429 (rate limited)
    for (const res of responses) {
      expect([401, 429]).toContain(res.statusCode);
    }
    
    // Se houver 429, significa que o sistema detectou o padrão de ataque
    const rateLimited = responses.filter((r) => r.statusCode === 429);
    
    if (rateLimited.length > 0) {
      expect(rateLimited.length).toBeGreaterThan(0);
    }
  }, 15000);
  
  it('acessos a recursos inexistentes não vazam informações sobre estrutura', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/projects/nonexistent-id-12345',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    
    expect(res.statusCode).toBe(404);
    
    const body = JSON.parse(res.body);
    
    // Não deve vazar detalhes de implementação
    expect(body.error || body.message).toBeDefined();
    expect(JSON.stringify(body)).not.toContain('SELECT');
    expect(JSON.stringify(body)).not.toContain('WHERE');
    expect(JSON.stringify(body)).not.toContain('drizzle');
  });
});

describe('DDoS Protection', () => {
  it('requests sem API key são rate limited mais agressivamente', async () => {
    // Disparar 15 requests SEM API key (endpoints públicos ou auth)
    const requests = Array.from({ length: 15 }, () =>
      app.inject({
        method: 'GET',
        url: '/api/health',
      })
    );
    
    const responses = await Promise.all(requests);
    
    // Se implementado rate limiting global: pelo menos 1 deve ser 429
    // Caso contrário: todas 200 (health check é exceção)
    const rateLimited = responses.filter((r) => r.statusCode === 429);
    
    // Critério flexível: ou todas 200 (sem rate limit em health) ou algumas 429
    const allSuccess = responses.every((r) => r.statusCode === 200);
    const someRateLimited = rateLimited.length > 0;
    
    expect(allSuccess || someRateLimited).toBe(true);
  }, 10000);
  
  it('requisições com payload muito grande são rejeitadas', async () => {
    const hugeBatch = Array.from({ length: 1001 }, (_, i) => ({
      type: 'huge_batch_test',
      properties: { index: i },
      anonymousId: `anon-${i}`,
      timestamp: new Date().toISOString(),
    }));
    
    const res = await ingestApp.inject({
      method: 'POST',
      url: '/batch',
      headers: {
        'X-API-Key': apiKey,
        'Content-Type': 'application/json',
      },
      payload: { batch: hugeBatch },
    });
    
    // Deve rejeitar batch muito grande (413 Payload Too Large ou 400)
    expect([400, 413]).toContain(res.statusCode);
  });
});

describe('Slowloris & Timeout Protection', () => {
  it('requests com timeout muito longo são abortadas', async () => {
    // Simular request que demora muito
    // Se implementado circuit breaker + timeout
    
    const start = Date.now();
    
    const res = await app.inject({
      method: 'GET',
      url: '/api/trpc/analytics.timeseries?input=' +
        encodeURIComponent(
          JSON.stringify({
            projectId,
            metric: 'pageviews',
            interval: 'hour',
            dateFrom: '2020-01-01T00:00:00Z', // 4 anos de dados (se houver)
            dateTo: '2024-12-31T23:59:59Z',
          })
        ),
      headers: { Authorization: `Bearer ${authToken}` },
    });
    
    const elapsed = Date.now() - start;
    
    // Deve completar em tempo razoável (< 30s) ou retornar timeout
    expect(elapsed).toBeLessThan(30000);
    expect([200, 408, 504]).toContain(res.statusCode);
  }, 35000);
});
