// tests/performance/dashboard-queries.js
// PARTE 4: Performance k6 — SLO de queries analíticas do dashboard
// Requisitos: 50 VUs concorrentes por 3 minutos
// SLOs: timeseries P95<2s/P99<5s, funnel P95<3s/P99<8s, top_pages P95<1s/P99<2s

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

// Custom metrics
const queryErrors = new Counter('query_errors');
const timeseriesDuration = new Trend('timeseries_duration', true);
const funnelDuration = new Trend('funnel_duration', true);
const topPagesDuration = new Trend('top_pages_duration', true);

export const options = {
  scenarios: {
    // 50 usuários concorrentes consultando dashboard por 3 minutos
    dashboard_queries: {
      executor: 'constant-vus',
      vus: 50,
      duration: '3m',
    },
  },
  thresholds: {
    // SLO: 95% das queries em < 2s, 99% em < 5s
    'http_req_duration{name:timeseries}': ['p(95)<2000', 'p(99)<5000'],
    'http_req_duration{name:funnel}': ['p(95)<3000', 'p(99)<8000'],
    'http_req_duration{name:top_pages}': ['p(95)<1000', 'p(99)<2000'],
    
    // Taxa de erro
    query_errors: ['count<100'], // Menos de 100 erros em 3 minutos
    
    // Custom metrics
    timeseries_duration: ['p(95)<2000', 'p(99)<5000'],
    funnel_duration: ['p(95)<3000', 'p(99)<8000'],
    top_pages_duration: ['p(95)<1000', 'p(99)<2000'],
  },
};

// Configuração
const BASE_URL = __ENV.API_URL || 'http://localhost:3001';
const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';
const PROJECT_ID = __ENV.PROJECT_ID || 'test-project-id';

function makeAuthHeaders() {
  return {
    'Authorization': `Bearer ${AUTH_TOKEN}`,
    'Content-Type': 'application/json',
  };
}

export default function () {
  const headers = makeAuthHeaders();
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400 * 1000);

  // 1. Timeseries query — últimos 30 dias, agrupado por dia
  {
    const start = Date.now();
    const input = {
      projectId: PROJECT_ID,
      metric: 'pageviews',
      interval: 'day',
      dateFrom: thirtyDaysAgo.toISOString(),
      dateTo: now.toISOString(),
      filters: {},
    };
    
    const res = http.get(
      `${BASE_URL}/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify(input))}`,
      { headers, tags: { name: 'timeseries' } }
    );
    
    timeseriesDuration.add(Date.now() - start);
    
    const ok = check(res, {
      'timeseries: status 200': (r) => r.status === 200,
      'timeseries: has data points': (r) => {
        try {
          const body = JSON.parse(r.body);
          return body.result?.data?.length > 0;
        } catch {
          return false;
        }
      },
    });
    
    if (!ok) queryErrors.add(1);
  }

  sleep(1); // Simular navegação do usuário

  // 2. Top Pages query — páginas mais visitadas
  {
    const start = Date.now();
    const input = {
      projectId: PROJECT_ID,
      metric: 'pageviews',
      groupBy: 'page',
      dateFrom: thirtyDaysAgo.toISOString(),
      dateTo: now.toISOString(),
      limit: 20,
    };
    
    const res = http.get(
      `${BASE_URL}/api/trpc/analytics.topPages?input=${encodeURIComponent(JSON.stringify(input))}`,
      { headers, tags: { name: 'top_pages' } }
    );
    
    topPagesDuration.add(Date.now() - start);
    
    const ok = check(res, {
      'top_pages: status 200': (r) => r.status === 200,
      'top_pages: has results': (r) => {
        try {
          const body = JSON.parse(r.body);
          return body.result?.data?.length > 0;
        } catch {
          return false;
        }
      },
    });
    
    if (!ok) queryErrors.add(1);
  }

  sleep(1);

  // 3. Funnel analysis — 4 steps
  {
    const start = Date.now();
    const payload = {
      projectId: PROJECT_ID,
      steps: [
        { event: 'page_view', filters: { page: '/' } },
        { event: 'signup_start', filters: {} },
        { event: 'signup_complete', filters: {} },
        { event: 'first_event', filters: {} },
      ],
      dateFrom: thirtyDaysAgo.toISOString(),
      dateTo: now.toISOString(),
    };
    
    const res = http.post(
      `${BASE_URL}/api/trpc/analytics.funnel`,
      JSON.stringify(payload),
      { headers, tags: { name: 'funnel' } }
    );
    
    funnelDuration.add(Date.now() - start);
    
    const ok = check(res, {
      'funnel: status 200': (r) => r.status === 200,
      'funnel: has conversion rates': (r) => {
        try {
          const body = JSON.parse(r.body);
          return body.result?.data?.steps?.length === 4;
        } catch {
          return false;
        }
      },
    });
    
    if (!ok) queryErrors.add(1);
  }

  sleep(2); // Simular tempo de análise do usuário
}

// Setup
export function setup() {
  console.log('Setup: Verificando autenticação...');
  
  if (!AUTH_TOKEN) {
    console.warn('⚠️  AUTH_TOKEN não definido. Testes podem falhar.');
  }
  
  const healthCheck = http.get(`${BASE_URL}/api/health`);
  if (healthCheck.status !== 200) {
    throw new Error(`API não disponível. Status: ${healthCheck.status}`);
  }
  
  console.log(`✓ API disponível. Testando com projectId: ${PROJECT_ID}`);
  
  return {
    startTime: new Date().toISOString(),
  };
}

// Teardown
export function teardown(data) {
  console.log(`\nTeste de dashboard finalizado. Iniciado em: ${data.startTime}`);
  console.log('Validando se SLOs foram atingidos (veja thresholds acima).');
}
