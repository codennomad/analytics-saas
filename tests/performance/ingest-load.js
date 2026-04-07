// tests/performance/ingest-load.js
// PARTE 4: Performance k6 — Teste de carga sustentada e spike no ingest
// Requisitos: 1000 RPS sustentado (5min) + spike 5000 RPS
// Thresholds: P50<20ms, P95<100ms, P99<200ms, errors<0.1%

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// Custom metrics
const errorRate = new Rate('errors');
const ingestDuration = new Trend('ingest_duration', true);

export const options = {
  scenarios: {
    // Cenário 1: Carga sustentada — 1000 RPS por 5 minutos
    sustained_load: {
      executor: 'constant-arrival-rate',
      rate: 1000,
      timeUnit: '1s',
      duration: '5m',
      preAllocatedVUs: 200,
      maxVUs: 500,
    },
    // Cenário 2: Pico — rampa até 5000 RPS
    spike: {
      executor: 'ramping-arrival-rate',
      startRate: 100,
      stages: [
        { duration: '1m', target: 1000 },   // Warm-up
        { duration: '2m', target: 5000 },   // Rampa ao pico
        { duration: '2m', target: 5000 },   // Sustenta pico
        { duration: '1m', target: 100 },    // Cool-down
      ],
      preAllocatedVUs: 500,
      maxVUs: 1000,
      startTime: '6m', // Inicia após sustained_load terminar
    },
  },
  thresholds: {
    // SLOs de latência
    http_req_duration: ['p(50)<20', 'p(95)<100', 'p(99)<200'], // ms
    
    // Taxa de erro máxima
    errors: ['rate<0.001'], // < 0.1% de erro
    
    // Métrica customizada de ingestão
    ingest_duration: ['p(99)<200'],
  },
};

// Configuração
const BASE_URL = __ENV.INGEST_URL || 'http://localhost:4000';
const API_KEY = __ENV.API_KEY || 'test-api-key';

export default function () {
  // Gerar batch de 10 eventos variados
  const batch = Array.from({ length: 10 }, (_, i) => ({
    type: ['page_view', 'click', 'form_submit', 'purchase'][i % 4],
    properties: {
      url: `/page-${Math.floor(Math.random() * 100)}`,
      value: Math.random() * 100,
      timestamp: Date.now(),
    },
    anonymousId: `anon-${Math.floor(Math.random() * 10000)}`,
    timestamp: new Date().toISOString(),
  }));

  // Medir tempo de ingestão
  const start = Date.now();
  const res = http.post(
    `${BASE_URL}/batch`,
    JSON.stringify({ batch }),
    {
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': API_KEY,
      },
    }
  );
  ingestDuration.add(Date.now() - start);

  // Validações
  const ok = check(res, {
    'status is 200': (r) => r.status === 200,
    'response time < 200ms': (r) => r.timings.duration < 200,
    'received count matches': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.received === 10;
      } catch {
        return false;
      }
    },
    'no quota exceeded': (r) => {
      try {
        const body = JSON.parse(r.body);
        return body.status !== 'exceeded';
      } catch {
        return true; // Sem erro de parsing = ok
      }
    },
  });

  errorRate.add(!ok);

  // Fire-and-continue (sem sleep intencional — k6 já controla taxa)
  sleep(0);
}

// Setup: inicializar ambiente
export function setup() {
  console.log('Setup: Verificando conectividade com ingest...');
  const healthCheck = http.get(`${BASE_URL}/health`);
  
  if (healthCheck.status !== 200) {
    throw new Error(`Ingest não disponível. Status: ${healthCheck.status}`);
  }
  
  console.log('✓ Ingest disponível. Iniciando testes de carga...');
  
  return {
    startTime: new Date().toISOString(),
  };
}

// Teardown: análise final
export function teardown(data) {
  console.log(`\nTeste finalizado. Iniciado em: ${data.startTime}`);
  console.log('Verifique métricas acima para validação dos SLOs.');
}
