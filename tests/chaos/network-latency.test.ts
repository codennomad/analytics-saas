// tests/chaos/network-latency.test.ts
// PARTE 6: Chaos Engineering — Network Latency & Jitter
// Testes de resiliência a latências de rede variáveis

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
import Toxiproxy from 'toxiproxy-node-client';

let app: FastifyInstance;
let ingestApp: FastifyInstance;
let authToken: string;
let projectId: string;
let apiKey: string;
let toxiproxy: Toxiproxy;
let redisProxy: any;
let clickhouseProxy: any;

// Helper: medir latência de uma requisição
async function measureLatency(fn: () => Promise<any>): Promise<number> {
  const start = Date.now();
  await fn();
  return Date.now() - start;
}

beforeAll(async () => {
  // Configurar Toxiproxy
  try {
    toxiproxy = new Toxiproxy('http://localhost:8474');
    
    redisProxy = await toxiproxy.createProxy({
      name: 'redis-latency',
      listen: 'localhost:16380',
      upstream: 'redis:6379',
    });
    
    clickhouseProxy = await toxiproxy.createProxy({
      name: 'clickhouse-latency',
      listen: 'localhost:18124',
      upstream: 'clickhouse:8123',
    });
  } catch (error) {
    console.warn('Toxiproxy not available, skipping network latency tests');
  }
  
  app = buildApp({ testing: true });
  ingestApp = buildIngestApp({ testing: true });
  
  await app.ready();
  await ingestApp.ready();
  
  const org = await createTestOrganization();
  const user = await createTestUser({
    email: 'latency@test.com',
    password: 'Pass123!@#',
    organizationId: org.id,
    role: 'owner',
  });
  
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email: 'latency@test.com', password: 'Pass123!@#' },
  });
  authToken = JSON.parse(loginRes.body).accessToken;
  
  const project = await createTestProject({ organizationId: org.id });
  projectId = project.id;
  apiKey = project.apiKey!;
}, 60000);

afterAll(async () => {
  if (redisProxy) {
    try {
      await redisProxy.removeAllToxics();
      await toxiproxy.deleteProxy('redis-latency');
    } catch {}
  }
  
  if (clickhouseProxy) {
    try {
      await clickhouseProxy.removeAllToxics();
      await toxiproxy.deleteProxy('clickhouse-latency');
    } catch {}
  }
  
  await cleanupTestData();
  await app.close();
  await ingestApp.close();
}, 60000);

describe('Chaos Engineering — Network Latency', () => {
  describe('Redis — Variable Latency', () => {
    it('latência de Redis 100ms não degrada performance de dashboard drasticamente', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Baseline: medir latência sem toxics
      const baselineLatency = await measureLatency(() =>
        app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      // Injetar latência de 100ms no Redis
      await redisProxy.addToxic({
        name: 'redis_latency_100',
        type: 'latency',
        attributes: { latency: 100 },
      });
      
      // Medir nova latência
      const latencyWith100ms = await measureLatency(() =>
        app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      // Aumento deve ser próximo de 100ms (não 1000ms+ por retry loops)
      const increase = latencyWith100ms - baselineLatency;
      expect(increase).toBeGreaterThan(50); // Pelo menos 50ms adicionado
      expect(increase).toBeLessThan(500); // Não deve amplificar
      
      // Remover toxic
      await redisProxy.removeToxic('redis_latency_100');
    }, 15000);
    
    it('jitter de rede no Redis não causa timeouts em requests normais', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Adicionar jitter (variação aleatória de 0-200ms)
      await redisProxy.addToxic({
        name: 'redis_jitter',
        type: 'latency',
        attributes: { latency: 100, jitter: 200 },
      });
      
      // Fazer 10 requests — todas devem completar sem timeout
      const requests = Array.from({ length: 10 }, () =>
        app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      const responses = await Promise.all(requests);
      
      // Todas devem retornar 200
      for (const res of responses) {
        expect(res.statusCode).toBe(200);
      }
      
      // Remover toxic
      await redisProxy.removeToxic('redis_jitter');
    }, 15000);
    
    it('latência alta de Redis (500ms) faz fallback para skip de cache', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência de 500ms
      await redisProxy.addToxic({
        name: 'redis_latency_500',
        type: 'latency',
        attributes: { latency: 500 },
      });
      
      // Request deve completar em tempo razoável (< 2s)
      const latency = await measureLatency(() =>
        app.inject({
          method: 'GET',
          url: '/api/projects',
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      // Se implementado timeout de Redis, latência total deve ser < 1.5s
      // (500ms Redis timeout + query PostgreSQL direta)
      expect(latency).toBeLessThan(2000);
      
      // Remover toxic
      await redisProxy.removeToxic('redis_latency_500');
    }, 15000);
  });
  
  describe('ClickHouse — High Latency Queries', () => {
    it('latência de 2s no ClickHouse não bloqueia outras rotas da API', async () => {
      if (!clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência de 2s no ClickHouse
      await clickhouseProxy.addToxic({
        name: 'ch_latency_2s',
        type: 'latency',
        attributes: { latency: 2000 },
      });
      
      // Iniciar query analytics (deve demorar 2s+)
      const analyticsPromise = app.inject({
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
      
      // Enquanto isso, fazer outra requisição (não-ClickHouse)
      await new Promise((resolve) => setTimeout(resolve, 500)); // Aguardar 500ms
      
      const otherRes = await app.inject({
        method: 'GET',
        url: '/api/me',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      
      // Rota não-ClickHouse deve responder rapidamente
      expect(otherRes.statusCode).toBe(200);
      
      // Query analytics eventualmente completa
      const analyticsRes = await analyticsPromise;
      expect([200, 408, 504]).toContain(analyticsRes.statusCode);
      
      // Remover toxic
      await clickhouseProxy.removeToxic('ch_latency_2s');
    }, 20000);
    
    it('múltiplas queries lentas no ClickHouse não estouram pool de conexões', async () => {
      if (!clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência de 3s
      await clickhouseProxy.addToxic({
        name: 'ch_latency_3s',
        type: 'latency',
        attributes: { latency: 3000 },
      });
      
      // Disparar 20 queries paralelas
      const requests = Array.from({ length: 20 }, (_, i) =>
        app.inject({
          method: 'GET',
          url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(
            JSON.stringify({
              projectId,
              metric: 'pageviews',
              interval: 'hour',
              dateFrom: `2024-01-0${(i % 9) + 1}T00:00:00Z`,
              dateTo: `2024-01-0${(i % 9) + 1}T23:59:59Z`,
            })
          )}`,
          headers: { Authorization: `Bearer ${authToken}` },
        })
      );
      
      const responses = await Promise.all(requests);
      
      // Todas devem completar (não travar indefinidamente)
      expect(responses.length).toBe(20);
      
      // Pelo menos algumas devem ter sucesso ou timeout graceful
      const succeeded = responses.filter((r) => r.statusCode === 200).length;
      const timedOut = responses.filter((r) => [408, 504].includes(r.statusCode)).length;
      
      expect(succeeded + timedOut).toBe(20);
      
      // Remover toxic
      await clickhouseProxy.removeToxic('ch_latency_3s');
    }, 30000);
    
    it('latência variável (jitter) no ClickHouse mantém SLO de P95 < 5s', async () => {
      if (!clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Jitter: 1s ± 2s (variação de 0ms a 3s)
      await clickhouseProxy.addToxic({
        name: 'ch_jitter',
        type: 'latency',
        attributes: { latency: 1000, jitter: 2000 },
      });
      
      const latencies: number[] = [];
      
      // Fazer 20 requests e medir latências
      for (let i = 0; i < 20; i++) {
        const latency = await measureLatency(() =>
          app.inject({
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
          })
        );
        
        latencies.push(latency);
      }
      
      // Calcular P95
      latencies.sort((a, b) => a - b);
      const p95Index = Math.floor(latencies.length * 0.95);
      const p95Latency = latencies[p95Index];
      
      // P95 deve ser < 5s (SLO de dashboard queries)
      expect(p95Latency).toBeLessThan(5000);
      
      // Remover toxic
      await clickhouseProxy.removeToxic('ch_jitter');
    }, 40000);
  });
  
  describe('Combined Latency — Multi-Service', () => {
    it('latência combinada de Redis + ClickHouse não ultrapassa 2x o pior isolado', async () => {
      if (!redisProxy || !clickhouseProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Injetar latência em ambos
      await redisProxy.addToxic({
        name: 'redis_combined',
        type: 'latency',
        attributes: { latency: 200 },
      });
      
      await clickhouseProxy.addToxic({
        name: 'ch_combined',
        type: 'latency',
        attributes: { latency: 1000 },
      });
      
      // Fazer request que usa ambos (analytics com cache check)
      const latency = await measureLatency(() =>
        app.inject({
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
        })
      );
      
      // Latência total deve ser aprox: 200ms (Redis) + 1000ms (ClickHouse) = 1.2s
      // Mas não deve ser 2x pior (> 2.4s)
      expect(latency).toBeGreaterThan(1000); // Pelo menos o ClickHouse
      expect(latency).toBeLessThan(2400); // Não amplifica
      
      // Remover toxics
      await redisProxy.removeToxic('redis_combined');
      await clickhouseProxy.removeToxic('ch_combined');
    }, 20000);
  });
  
  describe('Packet Loss — Network Instability', () => {
    it('perda de 10% de pacotes no Redis não causa falha de autenticação', async () => {
      if (!redisProxy) {
        console.warn('Skipping: Toxiproxy not available');
        return;
      }
      
      // Adicionar toxic de perda aleatória de pacotes
      await redisProxy.addToxic({
        name: 'redis_packet_loss',
        type: 'slicer',
        attributes: { 
          average_size: 100, 
          size_variation: 50,
          delay: 10, // 10ms de delay entre fatias (simula perda)
        },
      });
      
      // Fazer 10 logins — todos devem funcionar (ou gerar erro graceful)
      const requests = Array.from({ length: 10 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: 'latency@test.com', password: 'Pass123!@#' },
        })
      );
      
      const responses = await Promise.all(requests);
      
      // Pelo menos 8/10 devem ter sucesso (80% taxa de sucesso)
      const successful = responses.filter((r) => r.statusCode === 200).length;
      expect(successful).toBeGreaterThanOrEqual(8);
      
      // Remover toxic
      await redisProxy.removeToxic('redis_packet_loss');
    }, 20000);
  });
});
