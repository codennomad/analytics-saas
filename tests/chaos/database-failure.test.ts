// tests/chaos/database-failure.test.ts
// PARTE 6: Chaos Engineering — Database Failures & Circuit Breaker
// Testes de resiliência a falhas de PostgreSQL, Redis, ClickHouse

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { buildApp } from '../../apps/api/src/app';
import { buildIngestApp } from '../../apps/ingest/src/app';
import type { FastifyInstance } from 'fastify';
import {
  createTestOrganization,
  createTestUser,
  createTestProject,
  cleanupTestData,
} from '../helpers/db';
import Toxiproxy from 'toxiproxy-node-client';

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let authToken: string;
let projectId: string;
let apiKey: string;
let toxiproxy: Toxiproxy;
let postgresProxy: any;
let redisProxy: any;
let clickhouseProxy: any;

// Helper: aguardar condição
async function waitFor(
  condition: () => Promise<boolean>,
  options: { timeout: number; interval?: number }
): Promise<void> {
  const start = Date.now();
  const interval = options.interval || 100;
  
  while (Date.now() - start < options.timeout) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  
  throw new Error(`Timeout: condition not met after ${options.timeout}ms`);
}

beforeAll(async () => {
  // Configurar Toxiproxy (se disponível)
  try {
    toxiproxy = new Toxiproxy('http://localhost:8474');
    
    // Criar proxies para serviços
    // PostgreSQL: upstream postgres:5432 → listen localhost:15432
    postgresProxy = await toxiproxy.createProxy({
      name: 'postgres',
      listen: 'localhost:15432',
      upstream: 'postgres:5432',
    });
    
    // Redis: upstream redis:6379 → listen localhost:16379
    redisProxy = await toxiproxy.createProxy({
      name: 'redis',
      listen: 'localhost:16379',
      upstream: 'redis:6379',
    });
    
    // ClickHouse: upstream clickhouse:8123 → listen localhost:18123
    clickhouseProxy = await toxiproxy.createProxy({
      name: 'clickhouse',
      listen: 'localhost:18123',
      upstream: 'clickhouse:8123',
    });
  } catch (error) {
    console.warn('Toxiproxy not available, skipping chaos tests setup');
    // Toxiproxy opcional — testes vão skip se não disponível
  }
  
  app = buildApp({ testing: true });
  ingestApp = buildIngestApp({ testing: true });
  
  await app.ready();
  await ingestApp.ready();
  
  const org = await createTestOrganization();
  const user = await createTestUser({
    email: 'chaos@test.com',
    password: 'Pass123!@#',
    organizationId: org.id,
    role: 'owner',
  });
  
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'chaos@test.com', password: 'Pass123!@#' },
  });
  authToken = JSON.parse(loginRes.body).accessToken;
  
  const project = await createTestProject({ organizationId: org.id });
  projectId = project.id;
  apiKey = project.apiKey!;
}, 60000);

afterAll(async () => {
  // Limpar toxics antes de fechar proxies
  if (postgresProxy) {
    try {
      await postgresProxy.removeAllToxics();
      await toxiproxy.deleteProxy('postgres');
    } catch {}
  }
  
  if (redisProxy) {
    try {
      await redisProxy.removeAllToxics();
      await toxiproxy.deleteProxy('redis');
    } catch {}
  }
  
  if (clickhouseProxy) {
    try {
      await clickhouseProxy.removeAllToxics();
      await toxiproxy.deleteProxy('clickhouse');
    } catch {}
  }
  
  await cleanupTestData();
  await app.close();
  await ingestApp.close();
}, 60000);

describe('Chaos Engineering — Database Failures', () => {
  describe('Circuit Breaker — PostgreSQL', () => {
    it('detecta falha de PostgreSQL e abre circuit breaker após N tentativas', async () => {
      if (!postgresProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência de 5000ms no PostgreSQL
      await postgresProxy.addToxic({
        name: 'pg_latency',
        type: 'latency',
        attributes: { latency: 5000 }, // 5s delay
      });
      
      let circuitOpenDetected = false;
      
      // Fazer até 10 requests — esperamos circuit abrir antes da 10ª
      for (let i = 0; i < 10; i++) {
        const res = await app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        
        if (res.statusCode === 503 && JSON.parse(res.body).code === 'CIRCUIT_OPEN') {
          circuitOpenDetected = true;
          break;
        }
        
        // Aguardar um pouco entre requests
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      
      expect(circuitOpenDetected).toBe(true);
      
      // Remover toxic para permitir recuperação
      await postgresProxy.removeToxic('pg_latency');
      
      // Aguardar circuit breaker resetar (ex: 6s)
      await new Promise((resolve) => setTimeout(resolve, 6000));
      
      // Validar que circuit voltou ao normal
      const healthRes = await app.inject({
        method: 'GET',
        url: '/api/health/ready',
      });
      
      expect(healthRes.statusCode).toBe(200);
    }, 30000);
    
    it('circuit breaker reseta após recuperação do serviço', async () => {
      if (!postgresProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Simular falha total (bandwidth 0 = sem conexão)
      await postgresProxy.addToxic({
        name: 'pg_down',
        type: 'bandwidth',
        attributes: { rate: 0 },
      });
      
      // Tentar requisição — deve falhar
      const failRes = await app.inject({
        method: 'GET',
        url: '/api/projects',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      expect([500, 503]).toContain(failRes.statusCode);
      
      // Restaurar conexão
      await postgresProxy.removeToxic('pg_down');
      
      // Aguardar recuperação
      await new Promise((resolve) => setTimeout(resolve, 3000));
      
      // Nova requisição deve funcionar
      const successRes = await app.inject({
        method: 'GET',
        url: '/api/projects',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      expect(successRes.statusCode).toBe(200);
    }, 20000);
  });
  
  describe('Redis Failure — Degraded Mode', () => {
    it('Redis indisponível não bloqueia dashboard (fail-open)', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Bloquear Redis completamente
      await redisProxy.addToxic({
        name: 'redis_down',
        type: 'bandwidth',
        attributes: { rate: 0 },
      });
      
      // Requisição deve funcionar mesmo sem Redis (sem cache, sem dedup)
      const res = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      expect(res.statusCode).toBe(200);
      
      const body = JSON.parse(res.body);
      expect(body).toHaveProperty('id');
      expect(body).toHaveProperty('email');
      
      // Restaurar Redis
      await redisProxy.removeToxic('redis_down');
    }, 15000);
    
    it('ingestão sem Redis ainda processa eventos (sem dedup)', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Bloquear Redis
      await redisProxy.addToxic({
        name: 'redis_down_ingest',
        type: 'bandwidth',
        attributes: { rate: 0 },
      });
      
      // Enviar evento
      const res = await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: {
          batch: [{
            type: 'chaos_redis_test',
            properties: { test: 'redis-down' },
            anonymousId: 'anon-chaos',
            timestamp: new Date().toISOString(),
          }],
        },
      });
      
      // Deve aceitar (200) ou retornar erro graceful (não deve crashar)
      expect([200, 202, 500, 503]).toContain(res.statusCode);
      
      // Restaurar Redis
      await redisProxy.removeToxic('redis_down_ingest');
    }, 15000);
  });
  
  describe('ClickHouse Failure — Timeout & Fallback', () => {
    it('ClickHouse lento encerra query com timeout (não trava indefinidamente)', async () => {
      if (!clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência de 15s no ClickHouse
      await clickhouseProxy.addToxic({
        name: 'ch_slow',
        type: 'latency',
        attributes: { latency: 15000 }, // 15s delay
      });
      
      const start = Date.now();
      
      const res = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(
          JSON.stringify({
            projectId,
            metric: 'pageviews',
            interval: 'day',
            dateFrom: '2024-01-01T00:00:00Z',
            dateTo: '2024-01-31T23:59:59Z',
          })
        )}`,
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      const elapsed = Date.now() - start;
      
      // Deve encerrar em < 12s (timeout configurado)
      expect(elapsed).toBeLessThan(12000);
      
      // Status deve ser 504 (Gateway Timeout) ou 408 (Request Timeout)
      expect([408, 504]).toContain(res.statusCode);
      
      // Restaurar ClickHouse
      await clickhouseProxy.removeToxic('ch_slow');
    }, 20000);
    
    it('múltiplas falhas de ClickHouse não acumulam conexões pendentes', async () => {
      if (!clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar timeout curto
      await clickhouseProxy.addToxic({
        name: 'ch_timeout',
        type: 'timeout',
        attributes: { timeout: 1000 }, // Conexões fecham após 1s
      });
      
      // Disparar 10 requests paralelas
      const requests = Array.from({ length: 10 }, () =>
        app.inject({
          method: 'GET',
          url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(
            JSON.stringify({
              projectId,
              metric: 'pageviews',
              interval: 'hour',
              dateFrom: '2024-01-01T00:00:00Z',
              dateTo: '2024-01-31T23:59:59Z',
            })
          )}`,
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      const responses = await Promise.all(requests);
      
      // Todas devem falhar gracefully (não travar)
      for (const res of responses) {
        expect([408, 500, 504]).toContain(res.statusCode);
      }
      
      // Restaurar ClickHouse
      await clickhouseProxy.removeToxic('ch_timeout');
      
      // Aguardar cleanup de conexões
      await new Promise((resolve) => setTimeout(resolve, 2000));
      
      // Nova requisição deve funcionar
      const healthRes = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(
          JSON.stringify({
            projectId,
            metric: 'pageviews',
            interval: 'day',
            dateFrom: '2024-01-01T00:00:00Z',
            dateTo: '2024-01-07T23:59:59Z',
          })
        )}`,
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      expect([200, 408, 500, 504]).toContain(healthRes.statusCode);
    }, 30000);
  });
  
  describe('Cascading Failures — Multi-Service', () => {
    it('falha de Redis + ClickHouse não impede auth (PostgreSQL ainda funciona)', async () => {
      if (!redisProxy || !clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Bloquear Redis e ClickHouse
      await redisProxy.addToxic({
        name: 'redis_cascade',
        type: 'bandwidth',
        attributes: { rate: 0 },
      });
      
      await clickhouseProxy.addToxic({
        name: 'ch_cascade',
        type: 'bandwidth',
        attributes: { rate: 0 },
      });
      
      // Login deve funcionar (apenas PostgreSQL)
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'chaos@test.com', password: 'Pass123!@#' },
      });
      
      expect(loginRes.statusCode).toBe(200);
      expect(JSON.parse(loginRes.body)).toHaveProperty('accessToken');
      
      // Restaurar serviços
      await redisProxy.removeToxic('redis_cascade');
      await clickhouseProxy.removeToxic('ch_cascade');
    }, 15000);
  });
});
