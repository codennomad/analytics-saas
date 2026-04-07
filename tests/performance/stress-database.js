// tests/performance/stress-database.js
// PARTE 4: Performance k6 — Stress test com concorrência crescente
// Requisitos: Stages 100→500→1000→0 VUs
// Objetivo: Sistema deve se recuperar — P95 < 500ms na fase de recovery

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// Custom metrics
const dbErrors = new Counter('db_errors');
const errorRate = new Rate('errors');
const recoveryLatency = new Trend('recovery_latency', true);

export const options = {
  stages: [
    { duration: '2m', target: 100 },    // Rampa inicial
    { duration: '5m', target: 500 },    // Stress moderado
    { duration: '2m', target: 1000 },   // Pico extremo
    { duration: '3m', target: 0 },      // Recuperação
  ],
  thresholds: {
    // Sistema deve se recuperar — após spike, latência volta ao normal
    'http_req_duration{phase:recovery}': ['p(95)<500'],
    
    // Durante stress, erro < 5%
    'http_req_duration{phase:stress}': ['p(99)<5000'],
    
    // Taxa de erro geral
    errors: ['rate<0.05'], // < 5% de erro durante todo o teste
    
    // Latência de recuperação
    recovery_latency: ['p(95)<500', 'p(99)<1000'],
  },
};

// Configuração
const INGEST_URL = __ENV.INGEST_URL || 'http://localhost:4000';
const API_URL = __ENV.API_URL || 'http://localhost:3001';
const API_KEY = __ENV.API_KEY || 'test-api-key';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';
const PROJECT_ID = __ENV.PROJECT_ID || 'test-project-id';

// Determinar fase do teste baseado no tempo
function getCurrentPhase() {
  const elapsed = (__ITER * __VU) % 720; // Aproximação baseada em iterações
  
  if (elapsed < 120) return 'ramp';
  if (elapsed < 420) return 'stress';
  if (elapsed < 540) return 'peak';
  return 'recovery';
}

export default function () {
  const phase = getCurrentPhase();
  
  // Mix de operações: 70% writes (ingest), 30% reads (analytics)
  const operation = Math.random() < 0.7 ? 'ingest' : 'analytics';
  
  if (operation === 'ingest') {
    // Write pressure - ingestão de eventos
    const batch = Array.from({ length: 5 }, (_, i) => ({
      type: 'stress_test_event',
      properties: {
        phase,
        iteration: __ITER,
        vu: __VU,
        value: Math.random() * 100,
      },
      anonymousId: `stress-${__VU}-${Math.floor(Math.random() * 100)}`,
      timestamp: new Date().toISOString(),
    }));
    
    const start = Date.now();
    const res = http.post(
      `${INGEST_URL}/batch`,
      JSON.stringify({ batch }),
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': API_KEY,
        },
        tags: { phase, operation: 'ingest' },
      }
    );
    
    const duration = Date.now() - start;
    if (phase === 'recovery') {
      recoveryLatency.add(duration);
    }
    
    const ok = check(res, {
      'ingest: status 200 or 429': (r) => r.status === 200 || r.status === 429,
      'ingest: response time acceptable': (r) => {
        if (phase === 'peak') return r.timings.duration < 5000;
        if (phase === 'recovery') return r.timings.duration < 500;
        return r.timings.duration < 2000;
      },
    });
    
    errorRate.add(!ok);
    if (!ok) dbErrors.add(1);
    
  } else {
    // Read pressure - queries analíticas
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400 * 1000);
    const now = new Date();
    
    const input = {
      projectId: PROJECT_ID,
      metric: 'pageviews',
      interval: 'hour',
      dateFrom: thirtyDaysAgo.toISOString(),
      dateTo: now.toISOString(),
      filters: { phase },
    };
    
    const start = Date.now();
    const res = http.get(
      `${API_URL}/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify(input))}`,
      {
        headers: {
          'Authorization': `Bearer ${AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        tags: { phase, operation: 'analytics' },
      }
    );
    
    const duration = Date.now() - start;
    if (phase === 'recovery') {
      recoveryLatency.add(duration);
    }
    
    const ok = check(res, {
      'analytics: status 200': (r) => r.status === 200,
      'analytics: response time acceptable': (r) => {
        if (phase === 'peak') return r.timings.duration < 10000;
        if (phase === 'recovery') return r.timings.duration < 1000;
        return r.timings.duration < 3000;
      },
    });
    
    errorRate.add(!ok);
    if (!ok) dbErrors.add(1);
  }
  
  // Sleep varia por fase
  if (phase === 'peak') {
    sleep(0.1); // Pressão máxima
  } else if (phase === 'recovery') {
    sleep(2); // Deixar sistema respirar
  } else {
    sleep(0.5);
  }
}

// Setup
export function setup() {
  console.log('Setup: Verificando conectividade com todos os serviços...');
  
  // Verificar ingest
  const ingestHealth = http.get(`${INGEST_URL}/health`);
  if (ingestHealth.status !== 200) {
    throw new Error(`Ingest não disponível. Status: ${ingestHealth.status}`);
  }
  
  // Verificar API
  const apiHealth = http.get(`${API_URL}/api/health`);
  if (apiHealth.status !== 200) {
    throw new Error(`API não disponível. Status: ${apiHealth.status}`);
  }
  
  console.log('✓ Todos os serviços disponíveis.');
  console.log('⚠️  ATENÇÃO: Teste de stress — pressão extrema no banco de dados.');
  console.log('   Monitorar: PostgreSQL connections, ClickHouse queries, Redis memory.');
  
  return {
    startTime: new Date().toISOString(),
  };
}

// Teardown
export function teardown(data) {
  console.log(`\nStress test finalizado. Iniciado em: ${data.startTime}`);
  console.log('Analisando métricas de recuperação...');
  console.log('IMPORTANTE: Verificar logs do banco para deadlocks ou connection pool exhaustion.');
}
