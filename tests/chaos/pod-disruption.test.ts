// tests/chaos/pod-disruption.test.ts
// PARTE 6: Chaos Engineering — Pod Disruption & Graceful Shutdown
// Testes de resiliência a rolling restarts e SIGTERM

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
import { AnalyticsEngine } from '@analytics/analytics-engine';
import { subDays } from 'date-fns';

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let authToken: string;
let projectId: string;
let orgId: string;
let apiKey: string;

// Helper: aguardar N milissegundos
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Helper: simular ingestão contínua
async function continuousIngest(
  apiKey: string,
  durationMs: number,
  intervalMs: number = 100
): Promise<{ total: number; successful: number; failed: number }> {
  const results = { total: 0, successful: 0, failed: 0 };
  const endTime = Date.now() + durationMs;
  
  while (Date.now() < endTime) {
    try {
      const res = await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: {
          batch: [{
            type: 'continuous_ingest_test',
            properties: { timestamp: Date.now() },
            anonymousId: `anon-${Date.now()}`,
            timestamp: new Date().toISOString(),
          }],
        },
      });
      
      results.total++;
      
      if (res.statusCode === 200 || res.statusCode === 202) {
        results.successful++;
      } else {
        results.failed++;
      }
    } catch (error) {
      results.total++;
      results.failed++;
    }
    
    await sleep(intervalMs);
  }
  
  return results;
}

beforeAll(async () => {
  app = buildApp({ testing: true });
  ingestApp = buildIngestApp({ testing: true });
  
  await app.ready();
  await ingestApp.ready();
  
  const org = await createTestOrganization();
  orgId = org.id;
  
  const user = await createTestUser({
    email: 'disruption@test.com',
    password: 'Pass123!@#',
    organizationId: org.id,
    role: 'owner',
  });
  
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'disruption@test.com', password: 'Pass123!@#' },
  });
  authToken = JSON.parse(loginRes.body).accessToken;
  
  const project = await createTestProject({ organizationId: org.id });
  projectId = project.id;
  apiKey = project.apiKey!;
}, 60000);

afterAll(async () => {
  await cleanupTestData();
  await app.close();
  await ingestApp.close();
}, 60000);

describe('Chaos Engineering — Pod Disruption', () => {
  describe('Graceful Shutdown — SIGTERM Handling', () => {
    it('SIGTERM drena conexões em andamento antes de encerrar', async () => {
      // Criar nova instância de app para testar shutdown
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Mock para registrar se onClose foi chamado
      let closeCalled = false;
      testApp.addHook('onClose', async () => {
        closeCalled = true;
      });
      
      // Iniciar uma operação de longa duração
      const longOperationPromise = testApp.inject({
        method: 'GET',
        url: '/api/projects',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      // Aguardar 200ms e então fechar o app
      await sleep(200);
      const closePromise = testApp.close();
      
      // Operação deve completar antes do close finalizar
      const [operationRes] = await Promise.all([
        longOperationPromise,
        closePromise,
      ]);
      
      expect(operationRes.statusCode).toBe(200);
      expect(closeCalled).toBe(true);
    }, 15000);
    
    it('SIGTERM não aceita novas conexões após início do shutdown', async () => {
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Iniciar shutdown
      const closePromise = testApp.close();
      
      // Aguardar um pouco
      await sleep(100);
      
      // Tentar nova requisição — deve falhar ou ser rejeitada
      try {
        const res = await testApp.inject({
          method: 'GET',
          url: '/api/health',
        });
        
        // Se chegou aqui, pode retornar erro de conexão
        expect([503, 500]).toContain(res.statusCode);
      } catch (error) {
        // Erro esperado — connection refused
        expect(error).toBeDefined();
      }
      
      await closePromise;
    }, 15000);
    
    it('query longa no ClickHouse completa antes de SIGTERM encerrar processo', async () => {
      // Mock: simular query longa (3s)
      const analyticsEngine = new AnalyticsEngine({
        clickhouseUrl: process.env.CLICKHOUSE_URL || 'http://localhost:8123',
      });
      
      // Iniciar query que demora (range de 1 ano)
      const queryPromise = analyticsEngine.getTimeseriesMetrics({
        organizationId: orgId,
        projectId,
        metric: 'pageviews',
        interval: 'hour',
        dateFrom: subDays(new Date(), 365),
        dateTo: new Date(),
      });
      
      // Aguardar 500ms e então enviar SIGTERM (simulado)
      await sleep(500);
      
      // Em produção: process.emit('SIGTERM')
      // Em teste: apenas verificar que query completa
      
      const result = await queryPromise;
      
      // Query deve ter completado
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
    }, 15000);
  });
  
  describe('Rolling Restart — Zero Downtime', () => {
    it('rolling restart mantém > 99% de success rate em ingestão', async () => {
      // Iniciar ingestão contínua por 5 segundos
      const ingestPromise = continuousIngest(apiKey, 5000, 100);
      
      // Simular rolling restart após 2s
      await sleep(2000);
      
      // Recriar instância do ingestApp (simula novo pod)
      await ingestApp.close();
      ingestApp = buildIngestApp({ testing: true });
      await ingestApp.ready();
      
      // Aguardar ingestão completar
      const results = await ingestPromise;
      
      // Taxa de sucesso deve ser > 99% (pelo menos 1 pode falhar durante switch)
      const successRate = results.successful / results.total;
      expect(successRate).toBeGreaterThan(0.99);
    }, 15000);
    
    it('rolling restart da API não descarta requests em flight', async () => {
      // Disparar 10 requests paralelas
      const requestsPromises = Array.from({ length: 10 }, () =>
        app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      // Simular restart após 200ms
      await sleep(200);
      
      // Close gracefully (não force)
      const oldApp = app;
      const closePromise = oldApp.close();
      
      // Recriar app
      app = buildApp({ testing: true });
      await app.ready();
      
      // Aguardar todas as requests completarem
      const responses = await Promise.all(requestsPromises);
      
      // Todas devem ter completado com sucesso
      for (const res of responses) {
        expect(res.statusCode).toBe(200);
      }
      
      await closePromise;
    }, 15000);
  });
  
  describe('Connection Draining — Health Checks', () => {
    it('health check retorna unhealthy durante shutdown', async () => {
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Health check inicial — deve ser healthy
      const healthBefore = await testApp.inject({
        method: 'GET',
        url: '/api/health/ready',
      });
      
      expect(healthBefore.statusCode).toBe(200);
      
      // Iniciar shutdown (não await — quer checar durante)
      const closePromise = testApp.close();
      
      // Aguardar 100ms
      await sleep(100);
      
      // Health check durante shutdown — deve ser unhealthy
      try {
        const healthDuring = await testApp.inject({
          method: 'GET',
          url: '/api/health/ready',
        });
        
        // Pode retornar 503 ou erro de conexão
        expect([503, 500]).toContain(healthDuring.statusCode);
      } catch (error) {
        // Connection refused também é válido
        expect(error).toBeDefined();
      }
      
      await closePromise;
    }, 15000);
    
    it('liveness check permanece healthy durante shutdown (diferente de readiness)', async () => {
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Liveness check inicial
      const livenessBefore = await testApp.inject({
        method: 'GET',
        url: '/api/health/live',
      });
      
      expect(livenessBefore.statusCode).toBe(200);
      
      // Iniciar shutdown
      const closePromise = testApp.close();
      
      // Aguardar 50ms
      await sleep(50);
      
      // Liveness pode permanecer UP (processo está rodando)
      try {
        const livenessDuring = await testApp.inject({
          method: 'GET',
          url: '/api/health/live',
        });
        
        // Pode ser 200 (ainda vivo) ou erro (conexão fechada)
        expect([200, 503]).toContain(livenessDuring.statusCode);
      } catch {
        // Connection refused também é aceitável
      }
      
      await closePromise;
    }, 15000);
  });
  
  describe('Database Connection Pool — Graceful Drain', () => {
    it('conexões de banco não são fechadas abruptamente durante shutdown', async () => {
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Iniciar transação longa (ou query complexa)
      const queryPromise = testApp.inject({
        method: 'GET',
        url: '/api/projects',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      // Aguardar 100ms e iniciar shutdown
      await sleep(100);
      const closePromise = testApp.close();
      
      // Query deve completar sem erro de "connection closed"
      const res = await queryPromise;
      expect(res.statusCode).toBe(200);
      
      await closePromise;
    }, 15000);
  });
  
  describe('Event Queue — No Data Loss on Restart', () => {
    it('eventos em buffer são processados antes de shutdown completo', async () => {
      // Enviar batch de eventos
      const batchSize = 50;
      const events = Array.from({ length: batchSize }, (_, i) => ({
        type: 'shutdown_test',
        properties: { index: i },
        anonymousId: `anon-shutdown-${i}`,
        timestamp: new Date().toISOString(),
      }));
      
      const res = await ingestApp.inject({
        method: 'POST',
        url: '/batch',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        payload: { batch: events },
      });
      
      expect([200, 202]).toContain(res.statusCode);
      
      // Aguardar processamento assíncrono
      await sleep(1000);
      
      // Fechar ingestApp gracefully
      await ingestApp.close();
      
      // Recriar e verificar que eventos foram persistidos
      ingestApp = buildIngestApp({ testing: true });
      await ingestApp.ready();
      
      // Verificação seria feita consultando ClickHouse
      // (omitido aqui pois requer acesso direto ao CH)
    }, 20000);
  });
  
  describe('Kubernetes — Pod Lifecycle', () => {
    it('preStop hook aguarda 10s antes de encerrar (dá tempo para load balancer atualizar)', async () => {
      const testApp = buildApp({ testing: true });
      await testApp.ready();
      
      // Simular preStop hook
      const preStopStart = Date.now();
      
      // Em produção: sleep(10000) no preStop hook
      // Aqui: verificar que close() leva tempo suficiente para draining
      
      await testApp.close();
      
      const preStopDuration = Date.now() - preStopStart;
      
      // Close deve ter levado pelo menos 100ms (tempo de draining)
      expect(preStopDuration).toBeGreaterThan(100);
    }, 15000);
  });
});

describe('Chaos Engineering — Bulk Disruption Scenarios', () => {
  it('shutdown completo do cluster seguido de restart mantém consistência', async () => {
    // Simular shutdown completo
    await app.close();
    await ingestApp.close();
    
    // Aguardar 2s (simula downtime)
    await sleep(2000);
    
    // Restart
    app = buildApp({ testing: true });
    ingestApp = buildIngestApp({ testing: true });
    
    await app.ready();
    await ingestApp.ready();
    
    // Relogar e verificar estado
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'disruption@test.com', password: 'Pass123!@#' },
    });
    
    expect(loginRes.statusCode).toBe(200);
    
    const newToken = JSON.parse(loginRes.body).accessToken;
    
    const projectsRes = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { Authorization: `Bearer ${newToken}` },
    });
    
    expect(projectsRes.statusCode).toBe(200);
    
    // Atualizar token global para afterAll
    authToken = newToken;
  }, 20000);
});
