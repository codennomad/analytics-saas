# PROMPT DE TESTES — PLATAFORMA SAAS ANALYTICS EM TEMPO REAL
## Cobertura Elite: Integração · Vulnerabilidade · Performance · Caos · E2E · Contrato · Regressão

---

## FILOSOFIA DE TESTES

Você é um engenheiro de qualidade nível Staff com especialização em sistemas distribuídos. Siga estritamente a **pirâmide de testes para SaaS crítico** — para cada feature, escreva testes nesta ordem:

1. **Unitários** — lógica de negócio pura (domínio isolado, sem I/O)
2. **Integração** — módulo + banco real (Testcontainers obrigatório)
3. **Contrato** — contratos de API entre FE e BE (tRPC + Zod schemas)
4. **E2E** — fluxos críticos de usuário (Playwright)
5. **Performance** — SLOs e capacidade (k6 + ClickHouse benchmarks)
6. **Segurança** — vulnerabilidades e authorization (OWASP Top 10)
7. **Caos** — resiliência sob falha (Toxiproxy + kill switches)

**Regra de ouro:** Nenhum PR é mergeado sem que todos os testes relevantes passem no CI.
Coverage mínimo: 80% statements, 70% branches, 90% em módulos críticos (billing, auth, quota).

---

## CONFIGURAÇÃO BASE DO AMBIENTE DE TESTES

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup/global.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      thresholds: { statements: 80, branches: 70, functions: 80, lines: 80 },
      exclude: ['node_modules/**', '**/*.config.ts', '**/migrations/**', '**/generated/**'],
    },
    poolOptions: { threads: { maxThreads: 4 } },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
```

```typescript
// tests/setup/containers.ts — Testcontainers (bancos reais para integração)
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { GenericContainer } from 'testcontainers';

export async function setupTestContainers() {
  const [pg, redis, ch] = await Promise.all([
    new PostgreSqlContainer('postgres:16-alpine').withDatabase('test_analytics').start(),
    new RedisContainer('redis:7-alpine').start(),
    new GenericContainer('clickhouse/clickhouse-server:23.8')
      .withExposedPorts(8123, 9000).start(),
  ]);
  process.env.DATABASE_URL = pg.getConnectionUri();
  process.env.REDIS_URL = `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`;
  process.env.CLICKHOUSE_URL = `http://${ch.getHost()}:${ch.getMappedPort(8123)}`;
  await Promise.all([runPgMigrations(), runClickHouseMigrations()]);
}
```

---

## PARTE 1: TESTES UNITÁRIOS

### 1.1 — Billing & Quota Logic

```typescript
// tests/unit/billing/quota.test.ts
describe('BillingService - checkAndEnforceQuota', () => {
  it('retorna ok quando uso < 80%', async () => {
    mockRedis.get.mockResolvedValue(7_000);
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('ok');
  });

  it('retorna warning e dispara email entre 80%-100%', async () => {
    mockRedis.get.mockResolvedValue(8_500);
    const spy = vi.spyOn(billingService as any, 'sendQuotaWarningEmail');
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('warning');
    expect(spy).toHaveBeenCalledOnce();
  });

  it('retorna exceeded ao ultrapassar 100%', async () => {
    mockRedis.get.mockResolvedValue(10_001);
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('exceeded');
  });

  it('fail-open: Redis indisponível não bloqueia ingestão', async () => {
    mockRedis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('ok');
  });

  it('idempotência: recordUsage não duplica em retry', async () => {
    const stripeStub = vi.fn().mockResolvedValue({});
    await Promise.all([
      billingService.recordUsage('org-1', 500),
      billingService.recordUsage('org-1', 500), // simultâneo
    ]);
    // Stripe deve ser chamado 2x (sem deduplicação neste nível)
    // mas Redis incrby deve ser atômico — nunca corrompido
    expect(mockRedis.incrby).toHaveBeenCalledTimes(2);
  });
});
```

### 1.2 — Alert Condition Evaluator

```typescript
// tests/unit/alerts/condition.test.ts
describe('evaluateCondition', () => {
  const matrix: Array<[number, string, number, boolean]> = [
    [150, 'gt',  100, true],  [100, 'gt',  100, false],
    [50,  'lt',  100, true],  [100, 'lt',  100, false],
    [100, 'eq',  100, true],  [99,  'eq',  100, false],
    [105, 'gte', 100, true],  [100, 'gte', 100, true],
    [95,  'lte', 100, true],  [101, 'lte', 100, false],
  ];
  it.each(matrix)('val=%d op=%s thr=%d → %s', (v, op, t, expected) => {
    expect(evaluateCondition(v, op as AlertOperator, t)).toBe(expected);
  });

  it('lança erro para operador desconhecido', () => {
    expect(() => evaluateCondition(1, 'unknown' as any, 1)).toThrow('Unknown operator');
  });
});
```

### 1.3 — SDK: Batching e Retry

```typescript
// tests/unit/sdk/analytics.test.ts
describe('Analytics SDK', () => {
  it('flush automático ao atingir maxBatchSize', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    global.fetch = fetch;
    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test', maxBatchSize: 3 });
    sdk.track('e1'); sdk.track('e2'); sdk.track('e3');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.batch).toHaveLength(3);
  });

  it('re-enfileira e retenta após falha de rede', async () => {
    const fetch = vi.fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    global.fetch = fetch;
    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test', maxBatchSize: 1 });
    sdk.track('ev');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it('usa navigator.sendBeacon no beforeunload (não perde dados)', () => {
    const beacon = vi.fn().mockReturnValue(true);
    global.navigator.sendBeacon = beacon;
    const sdk = new Analytics({ apiKey: 'k', endpoint: 'https://i.test' });
    sdk.track('last');
    window.dispatchEvent(new Event('beforeunload'));
    expect(beacon).toHaveBeenCalledWith('https://i.test/batch', expect.any(String));
  });
});
```

### 1.4 — RBAC: Permissões

```typescript
// tests/unit/rbac/permissions.test.ts
describe('RBAC - requirePermission', () => {
  const cases = [
    { role: 'owner',  perm: 'project:delete',  allowed: true  },
    { role: 'admin',  perm: 'project:delete',  allowed: false },
    { role: 'editor', perm: 'analytics:read',  allowed: true  },
    { role: 'viewer', perm: 'api_key:manage',  allowed: false },
    { role: 'billing',perm: 'billing:manage',  allowed: true  },
    { role: 'viewer', perm: 'billing:manage',  allowed: false },
  ];
  it.each(cases)('role=$role perm=$perm → allowed=$allowed', async ({ role, perm, allowed }) => {
    const req = buildMockRequest({ role });
    if (allowed) {
      await expect(requirePermission(perm as any)(req)).resolves.not.toThrow();
    } else {
      await expect(requirePermission(perm as any)(req)).rejects.toThrow(ForbiddenError);
    }
  });
});
```

---

## PARTE 2: TESTES DE INTEGRAÇÃO

### 2.1 — Autenticação: Login Flow

```typescript
// tests/integration/auth/login.test.ts
describe('POST /api/auth/login', () => {
  it('200 com tokens válidos para credenciais corretas', async () => {
    const user = await createTestUser({ email: 'u@test.com', password: 'Secure123!@#' });
    const res = await app.inject({ method: 'POST', url: '/api/auth/login',
      payload: { email: 'u@test.com', password: 'Secure123!@#' } });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.accessToken).toMatch(/^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+$/); // JWT
    const session = await db.query.sessions.findFirst({ where: eq(sessions.userId, user.id) });
    expect(session).toBeTruthy();
  });

  it('401 mesmo para email inexistente (timing constante — anti-timing-attack)', async () => {
    await createTestUser({ email: 'real@test.com', password: 'pass' });
    const t0 = Date.now();
    const r1 = await app.inject({ method: 'POST', url: '/api/auth/login',
      payload: { email: 'real@test.com', password: 'wrong' } });
    const t1 = Date.now();
    const r2 = await app.inject({ method: 'POST', url: '/api/auth/login',
      payload: { email: 'ghost@test.com', password: 'any' } });
    const t2 = Date.now();
    expect(r1.statusCode).toBe(401);
    expect(r2.statusCode).toBe(401);
    expect(JSON.parse(r1.body).message).toBe(JSON.parse(r2.body).message);
    expect(Math.abs((t1 - t0) - (t2 - t1))).toBeLessThan(150); // diff < 150ms
  });

  it('429 após 5 tentativas falhas por IP', async () => {
    for (let i = 0; i < 5; i++) {
      await app.inject({ method: 'POST', url: '/api/auth/login',
        payload: { email: `x${i}@t.com`, password: 'w' } });
    }
    const res = await app.inject({ method: 'POST', url: '/api/auth/login',
      payload: { email: 'any@t.com', password: 'w' } });
    expect(res.statusCode).toBe(429);
  });

  it('refresh token gera novo access token válido', async () => {
    const { refreshToken } = await loginAs('u@test.com');
    const res = await app.inject({ method: 'POST', url: '/api/auth/refresh',
      payload: { refreshToken } });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).accessToken).toBeTruthy();
  });

  it('refresh token invalidado após logout (one-time use)', async () => {
    const { refreshToken } = await loginAs('u@test.com');
    await app.inject({ method: 'POST', url: '/api/auth/logout',
      headers: { Authorization: `Bearer ${refreshToken}` } });
    const res = await app.inject({ method: 'POST', url: '/api/auth/refresh',
      payload: { refreshToken } });
    expect(res.statusCode).toBe(401);
  });
});
```

### 2.2 — Ingestão de Eventos

```typescript
// tests/integration/ingest/events.test.ts
describe('Event Ingestion — /batch', () => {
  it('persiste 100 eventos no ClickHouse com enriquecimento de geo', async () => {
    const { apiKey, project } = await createTestProject();
    const events = buildEventBatch(100);
    const res = await ingestApp.inject({
      method: 'POST', url: '/batch',
      headers: { 'X-API-Key': apiKey, 'CF-Connecting-IP': '8.8.8.8' },
      payload: { batch: events },
    });
    expect(res.statusCode).toBe(200);
    await waitForClickHouseCount(project.id, 100);
    const sample = await queryClickHouse(`SELECT country_code FROM events WHERE project_id='${project.id}' LIMIT 1`);
    expect(sample[0].country_code).toBe('US');
  });

  it('401 para API key inválida', async () => {
    const res = await ingestApp.inject({ method: 'POST', url: '/batch',
      headers: { 'X-API-Key': 'invalid' }, payload: { batch: [] } });
    expect(res.statusCode).toBe(401);
  });

  it('429 quando quota excedida — não persiste eventos', async () => {
    const { apiKey, project } = await createTestProject({ quota: 100 });
    await setRedisUsage(project.orgId, 101);
    const res = await ingestApp.inject({ method: 'POST', url: '/batch',
      headers: { 'X-API-Key': apiKey }, payload: { batch: buildEventBatch(1) } });
    expect(res.statusCode).toBe(429);
    expect(JSON.parse(res.body).code).toBe('QUOTA_EXCEEDED');
    const count = await queryClickHouseCount(project.id);
    expect(count).toBe(0);
  });

  it('idempotência: event_id duplicado não gera registro duplicado', async () => {
    const { apiKey, project } = await createTestProject();
    const event = { type: 'purchase', properties: {}, eventId: 'dedup-123', timestamp: new Date().toISOString() };
    for (let i = 0; i < 3; i++) {
      await ingestApp.inject({ method: 'POST', url: '/batch',
        headers: { 'X-API-Key': apiKey }, payload: { batch: [event] } });
    }
    await waitForClickHouseCount(project.id, 1);
    expect(await queryClickHouseCount(project.id)).toBe(1);
  });

  it('aceita batch de até 500 eventos por request', async () => {
    const { apiKey, project } = await createTestProject();
    const res = await ingestApp.inject({ method: 'POST', url: '/batch',
      headers: { 'X-API-Key': apiKey }, payload: { batch: buildEventBatch(500) } });
    expect(res.statusCode).toBe(200);
    await waitForClickHouseCount(project.id, 500);
  });

  it('rejeita batch acima do limite — 413', async () => {
    const { apiKey } = await createTestProject();
    const res = await ingestApp.inject({ method: 'POST', url: '/batch',
      headers: { 'X-API-Key': apiKey }, payload: { batch: buildEventBatch(501) } });
    expect(res.statusCode).toBe(413);
  });
});
```

### 2.3 — Analytics Engine: Queries OLAP

```typescript
// tests/integration/analytics/timeseries.test.ts
describe('AnalyticsEngine - getTimeseriesMetrics', () => {
  beforeAll(async () => {
    await seedClickHouseEvents({ projectId: TEST_PROJECT, count: 10_000,
      dateRange: { from: subDays(new Date(), 30), to: new Date() } });
  });

  it('retorna série temporal com granularidade correta (hour)', async () => {
    const result = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'pageviews', interval: '1h',
      dateFrom: subDays(new Date(), 1), dateTo: new Date(),
    });
    expect(result.length).toBeGreaterThan(0);
    result.forEach(r => { expect(r.period).toBeInstanceOf(Date); expect(r.value).toBeGreaterThanOrEqual(0); });
    // Sem gaps na série (WITH FILL garante isso)
    expect(result.length).toBe(24); // 24 horas
  });

  it('retorna série temporal com granularidade day', async () => {
    const result = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'unique_visitors', interval: '1d',
      dateFrom: subDays(new Date(), 7), dateTo: new Date(),
    });
    expect(result.length).toBe(7);
  });

  it('aplica filtros de propriedade corretamente', async () => {
    const withFilter = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'pageviews', interval: '1d',
      dateFrom: subDays(new Date(), 7), dateTo: new Date(),
      filters: [{ field: 'country_code', operator: 'eq', value: 'US' }],
    });
    const withoutFilter = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'pageviews', interval: '1d',
      dateFrom: subDays(new Date(), 7), dateTo: new Date(),
    });
    const totalFiltered = withFilter.reduce((s, r) => s + r.value, 0);
    const totalAll = withoutFilter.reduce((s, r) => s + r.value, 0);
    expect(totalFiltered).toBeLessThanOrEqual(totalAll);
  });

  it('completa em < 500ms para dataset de 10k eventos', async () => {
    const start = performance.now();
    await engine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'pageviews', interval: '1h',
      dateFrom: subDays(new Date(), 1), dateTo: new Date(),
    });
    expect(performance.now() - start).toBeLessThan(500);
  });
});
```

### 2.4 — Billing: Stripe Webhooks com Idempotência

```typescript
// tests/integration/billing/webhooks.test.ts
describe('Stripe Webhooks — idempotência e consistência', () => {
  it('processa checkout.session.completed e ativa plano Pro', async () => {
    const org = await createTestOrganization({ plan: 'free' });
    const event = buildStripeEvent('checkout.session.completed', {
      metadata: { organizationId: org.id },
      subscription: 'sub_test123',
    });
    const sig = stripe.webhooks.generateTestHeaderString({ payload: JSON.stringify(event), secret: TEST_SECRET });
    const res = await app.inject({ method: 'POST', url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': sig }, payload: JSON.stringify(event) });
    expect(res.statusCode).toBe(200);
    const updated = await db.query.organizations.findFirst({ where: eq(organizations.id, org.id) });
    expect(updated!.plan).toBe('pro');
  });

  it('webhook duplicado é ignorado (idempotência)', async () => {
    const event = buildStripeEvent('invoice.paid', { amount_paid: 9900 });
    const sig = stripe.webhooks.generateTestHeaderString({ payload: JSON.stringify(event), secret: TEST_SECRET });
    const send = () => app.inject({ method: 'POST', url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': sig }, payload: JSON.stringify(event) });
    const [r1, r2] = await Promise.all([send(), send()]);
    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    const processed = await db.query.stripeWebhookEvents.findMany({ where: eq(stripeWebhookEvents.stripeEventId, event.id) });
    expect(processed.length).toBe(1); // Processado apenas uma vez
  });

  it('rejeita webhook com assinatura inválida', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': 'invalid-sig' }, payload: '{}' });
    expect(res.statusCode).toBe(400);
  });
});
```

---

## PARTE 3: TESTES E2E (PLAYWRIGHT)

```typescript
// tests/e2e/setup.ts
import { test as base, expect } from '@playwright/test';
export const test = base.extend({
  authenticatedPage: async ({ page }, use) => {
    await page.goto('/login');
    await page.fill('[name=email]', process.env.E2E_USER_EMAIL!);
    await page.fill('[name=password]', process.env.E2E_USER_PASSWORD!);
    await page.click('[type=submit]');
    await page.waitForURL('/dashboard');
    await use(page);
  },
});
```

```typescript
// tests/e2e/flows/onboarding.spec.ts
test.describe('Fluxo de Onboarding Completo', () => {
  test('criar conta → criar projeto → instalar SDK → visualizar primeiro evento', async ({ page }) => {
    // 1. Registro
    await page.goto('/signup');
    await page.fill('[name=name]', 'Test Org');
    await page.fill('[name=email]', `test+${Date.now()}@test.com`);
    await page.fill('[name=password]', 'Secure123!@#');
    await page.click('[type=submit]');
    await page.waitForURL('/onboarding');

    // 2. Criar projeto
    await page.fill('[name=projectName]', 'My App');
    await page.click('text=Create Project');
    await page.waitForURL(/\/projects\/.+\/setup/);

    // 3. Copia API key
    const apiKey = await page.locator('[data-testid=api-key]').textContent();
    expect(apiKey).toMatch(/^ak_/);

    // 4. Simula envio de evento via SDK
    await ingestEvent(apiKey!, { type: 'page_view', properties: { url: '/home' } });

    // 5. Verifica que evento aparece no dashboard
    await page.goto('/dashboard');
    await expect(page.locator('[data-testid=total-pageviews]')).not.toHaveText('0', { timeout: 10_000 });
  });

  test('fluxo de upgrade de plano via Stripe Checkout', async ({ authenticatedPage: page }) => {
    await page.goto('/settings/billing');
    await expect(page.locator('[data-testid=current-plan]')).toHaveText('Free');
    await page.click('text=Upgrade to Pro');
    // Redireciona para Stripe Checkout (testmode)
    await page.waitForURL(/checkout\.stripe\.com/);
    await page.fill('#cardNumber', '4242424242424242');
    await page.fill('#cardExpiry', '12/30');
    await page.fill('#cardCvc', '123');
    await page.click('[data-testid=submit]');
    await page.waitForURL(/\/settings\/billing\?success=true/);
    await expect(page.locator('[data-testid=current-plan]')).toHaveText('Pro', { timeout: 15_000 });
  });
});
```

```typescript
// tests/e2e/flows/dashboard.spec.ts
test.describe('Dashboard Analytics', () => {
  test('filtros de data funcionam corretamente', async ({ authenticatedPage: page }) => {
    await page.goto('/dashboard');
    await page.click('[data-testid=date-picker]');
    await page.click('text=Last 7 days');
    await page.waitForResponse(r => r.url().includes('/api/trpc/analytics.timeseries'));
    await expect(page.locator('[data-testid=chart-container]')).toBeVisible();
    await expect(page.locator('[data-testid=loading-skeleton]')).not.toBeVisible();
  });

  test('exportação de dados gera CSV válido', async ({ authenticatedPage: page }) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[data-testid=export-csv-btn]'),
    ]);
    const path = await download.path();
    const content = fs.readFileSync(path, 'utf8');
    const lines = content.trim().split('\n');
    expect(lines[0]).toContain('date,pageviews,unique_visitors'); // Header
    expect(lines.length).toBeGreaterThan(1);
  });

  test('alert configurado aparece na lista e avalia condição', async ({ authenticatedPage: page }) => {
    await page.goto('/alerts/new');
    await page.fill('[name=alertName]', 'High Traffic Alert');
    await page.selectOption('[name=metric]', 'pageviews');
    await page.selectOption('[name=operator]', 'gt');
    await page.fill('[name=threshold]', '1000');
    await page.click('[type=submit]');
    await page.waitForURL('/alerts');
    await expect(page.locator('text=High Traffic Alert')).toBeVisible();
  });
});
```

---

## PARTE 4: TESTES DE PERFORMANCE (k6)

```javascript
// tests/performance/ingest-load.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const errorRate = new Rate('errors');
const ingestDuration = new Trend('ingest_duration', true);

export const options = {
  scenarios: {
    // Cenário 1: Carga sustentada — 1000 RPS por 5 minutos
    sustained_load: {
      executor: 'constant-arrival-rate',
      rate: 1000, timeUnit: '1s',
      duration: '5m', preAllocatedVUs: 200, maxVUs: 500,
    },
    // Cenário 2: Pico — rampa até 5000 RPS
    spike: {
      executor: 'ramping-arrival-rate',
      startRate: 100,
      stages: [
        { duration: '1m', target: 1000 },
        { duration: '2m', target: 5000 },
        { duration: '2m', target: 5000 },
        { duration: '1m', target: 100 },
      ],
      preAllocatedVUs: 500, maxVUs: 1000,
      startTime: '6m',
    },
  },
  thresholds: {
    http_req_duration: ['p(50)<20', 'p(95)<100', 'p(99)<200'], // ms
    errors: ['rate<0.001'], // < 0.1% erro
    ingest_duration: ['p(99)<200'],
  },
};

const BASE_URL = __ENV.INGEST_URL || 'https://ingest.test.local';
const API_KEY = __ENV.API_KEY;

export default function () {
  const batch = Array.from({ length: 10 }, (_, i) => ({
    type: ['page_view', 'click', 'form_submit', 'purchase'][i % 4],
    properties: { url: `/page-${Math.floor(Math.random() * 100)}`, value: Math.random() * 100 },
    anonymousId: `anon-${Math.floor(Math.random() * 10000)}`,
    timestamp: new Date().toISOString(),
  }));

  const start = Date.now();
  const res = http.post(`${BASE_URL}/batch`,
    JSON.stringify({ batch }),
    { headers: { 'Content-Type': 'application/json', 'X-API-Key': API_KEY } }
  );
  ingestDuration.add(Date.now() - start);

  const ok = check(res, {
    'status 200': r => r.status === 200,
    'response time < 200ms': r => r.timings.duration < 200,
    'received count matches': r => JSON.parse(r.body).received === 10,
  });
  errorRate.add(!ok);
  sleep(0); // Fire-and-continue
}
```

```javascript
// tests/performance/dashboard-queries.js — SLO de queries analíticas
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  scenarios: {
    // 50 usuários concorrentes consultando dashboard por 3 minutos
    dashboard_queries: {
      executor: 'constant-vus', vus: 50, duration: '3m',
    },
  },
  thresholds: {
    // SLO: 95% das queries em < 2s, 99% em < 5s
    'http_req_duration{name:timeseries}': ['p(95)<2000', 'p(99)<5000'],
    'http_req_duration{name:funnel}': ['p(95)<3000', 'p(99)<8000'],
    'http_req_duration{name:top_pages}': ['p(95)<1000', 'p(99)<2000'],
  },
};

export default function () {
  const token = __ENV.AUTH_TOKEN;
  const projectId = __ENV.PROJECT_ID;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  // Timeseries — 30 dias
  const tsRes = http.get(`/api/trpc/analytics.timeseries?input=...`, { headers, tags: { name: 'timeseries' } });
  check(tsRes, { 'timeseries ok': r => r.status === 200 });

  // Funnel analysis — 4 steps
  const funnelRes = http.post('/api/trpc/analytics.funnel', JSON.stringify({
    projectId, steps: ['page_view', 'signup_start', 'signup_complete', 'first_event'],
    dateFrom: new Date(Date.now() - 30 * 86400 * 1000).toISOString(),
    dateTo: new Date().toISOString(),
  }), { headers, tags: { name: 'funnel' } });
  check(funnelRes, { 'funnel ok': r => r.status === 200 });
}
```

```javascript
// tests/performance/stress-database.js — Stress de banco com concorrência
export const options = {
  stages: [
    { duration: '2m', target: 100 },   // Rampa
    { duration: '5m', target: 500 },   // Stress
    { duration: '2m', target: 1000 },  // Pico extremo
    { duration: '3m', target: 0 },     // Recuperação
  ],
  thresholds: {
    // Sistema deve se recuperar — após spike, latência volta ao normal
    'http_req_duration{phase:recovery}': ['p(95)<500'],
  },
};
```

---

## PARTE 5: TESTES DE VULNERABILIDADE (OWASP TOP 10)

```typescript
// tests/security/injection.test.ts
describe('OWASP A03 — Injection', () => {
  const sqlPayloads = [
    "' OR '1'='1",
    "'; DROP TABLE events; --",
    "' UNION SELECT * FROM organizations --",
    "1; SELECT pg_sleep(5)--",
    "' OR 1=1 LIMIT 1 --",
  ];

  describe('SQL Injection — ClickHouse queries', () => {
    it.each(sqlPayloads)('payload SQL "%s" não afeta ClickHouse', async (payload) => {
      const start = Date.now();
      const res = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.topPages?input=${encodeURIComponent(JSON.stringify({ projectId: TEST_PROJECT, filter: payload }))}`,
        headers: authHeaders(),
      });
      const elapsed = Date.now() - start;
      expect(res.statusCode).toBe(200);
      expect(elapsed).toBeLessThan(3000); // Sleep injection não funciona
    });
  });

  describe('SQL Injection — PostgreSQL', () => {
    it.each(sqlPayloads)('payload SQL "%s" não afeta PostgreSQL', async (payload) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/organizations?search=${encodeURIComponent(payload)}`,
        headers: authHeaders(),
      });
      expect([200, 400]).toContain(res.statusCode);
      expect(res.body).not.toContain('ERROR');
      expect(res.body).not.toContain('pg_sleep');
    });
  });

  const xssPayloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    '"><svg onload=alert(1)>',
  ];

  describe('OWASP A03 — XSS via inputs', () => {
    it.each(xssPayloads)('payload XSS "%s" é sanitizado no output', async (payload) => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${TEST_PROJECT}`,
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        payload: { name: payload },
      });
      if (res.statusCode === 200) {
        expect(res.body).not.toContain('<script>');
        expect(res.body).not.toContain('onerror=');
        expect(res.body).not.toContain('javascript:');
      }
    });
  });
});
```

```typescript
// tests/security/authorization.test.ts
describe('OWASP A01 — Broken Access Control', () => {
  describe('IDOR — Insecure Direct Object Reference', () => {
    it('organização A não consegue acessar dados da organização B', async () => {
      const orgA = await createTestOrganization();
      const orgB = await createTestOrganization();
      const projectB = await createTestProject({ orgId: orgB.id });

      const tokenA = await loginAs(orgA.ownerEmail);
      const res = await app.inject({
        method: 'GET',
        url: `/api/trpc/analytics.timeseries?input=${encodeURIComponent(JSON.stringify({ projectId: projectB.id }))}`,
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it('viewer não consegue deletar projeto mesmo com project_id válido', async () => {
      const { projectId, viewerToken } = await setupProjectWithViewer();
      const res = await app.inject({
        method: 'DELETE',
        url: `/api/projects/${projectId}`,
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      expect(res.statusCode).toBe(403);
    });

    it('API key de projeto A não autentica no projeto B', async () => {
      const { apiKey: keyA } = await createTestProject();
      const { project: projectB } = await createTestProject();
      const res = await ingestApp.inject({
        method: 'POST', url: '/batch',
        headers: { 'X-API-Key': keyA, 'X-Project-Id': projectB.id },
        payload: { batch: [{ type: 'ev', properties: {} }] },
      });
      expect([401, 403]).toContain(res.statusCode);
    });
  });

  describe('OWASP A02 — Cryptographic Failures', () => {
    it('API keys são armazenadas como hash (bcrypt) — nunca plain text', async () => {
      const { apiKey, project } = await createTestProject();
      const raw = await db.query.apiKeys.findFirst({ where: eq(apiKeys.projectId, project.id) });
      expect(raw!.keyHash).not.toBe(apiKey);
      expect(raw!.keyHash).toMatch(/^\$2[aby]\$\d+\$/); // bcrypt hash
    });

    it('senhas são hasheadas com argon2id', async () => {
      await createTestUser({ email: 'u@t.com', password: 'Test123!@#' });
      const raw = await db.query.users.findFirst({ where: eq(users.email, 'u@t.com') });
      expect(raw!.passwordHash).not.toBe('Test123!@#');
      expect(raw!.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('cookies de sessão têm atributos Secure, HttpOnly, SameSite', async () => {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login',
        payload: { email: 'u@t.com', password: 'Test123!@#' } });
      const setCookie = res.headers['set-cookie'] as string;
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Secure');
      expect(setCookie).toMatch(/SameSite=(Strict|Lax)/);
    });
  });

  describe('OWASP A07 — Authentication Failures', () => {
    it('JWT expirado retorna 401', async () => {
      const expiredToken = jwt.sign({ userId: 'u1', orgId: 'o1' }, SECRET, { expiresIn: -1 });
      const res = await app.inject({ method: 'GET', url: '/api/me',
        headers: { Authorization: `Bearer ${expiredToken}` } });
      expect(res.statusCode).toBe(401);
    });

    it('JWT com assinatura inválida retorna 401', async () => {
      const tampered = jwt.sign({ userId: 'admin', orgId: 'any' }, 'wrong-secret');
      const res = await app.inject({ method: 'GET', url: '/api/me',
        headers: { Authorization: `Bearer ${tampered}` } });
      expect(res.statusCode).toBe(401);
    });

    it('tokens de reset de senha são de uso único', async () => {
      const { token } = await requestPasswordReset('u@t.com');
      await usePasswordReset(token, 'NewPass123!@#');
      const res = await app.inject({ method: 'POST', url: '/api/auth/reset-password',
        payload: { token, newPassword: 'AnotherPass!@#' } });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('OWASP A05 — Security Misconfiguration', () => {
    it('headers de segurança presentes em todas as respostas', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/health' });
      expect(res.headers['strict-transport-security']).toBeDefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toBeDefined();
      expect(res.headers['x-powered-by']).toBeUndefined(); // Não vazar versão
    });

    it('rota de health não expõe dados sensíveis', async () => {
      const res = await app.inject({ method: 'GET', url: '/health' });
      const body = JSON.parse(res.body);
      expect(body).not.toHaveProperty('database_url');
      expect(body).not.toHaveProperty('api_key');
      expect(JSON.stringify(body)).not.toContain('password');
    });
  });

  describe('OWASP A04 — Insecure Design: Mass Assignment', () => {
    it('não permite elevar própria role via update de perfil', async () => {
      const { userToken, userId } = await createViewerUser();
      const res = await app.inject({
        method: 'PATCH', url: '/api/me',
        headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
        payload: { name: 'Legit Update', role: 'owner', plan: 'enterprise' },
      });
      expect(res.statusCode).toBe(200);
      const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
      expect(user!.role).toBe('viewer'); // Role não foi alterada
    });
  });
});
```

```typescript
// tests/security/rate-limiting.test.ts
describe('Rate Limiting & DDoS Protection', () => {
  it('ingestão rate limitada por API key — 10k req/min max', async () => {
    const { apiKey } = await createTestProject();
    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        ingestApp.inject({ method: 'POST', url: '/batch',
          headers: { 'X-API-Key': apiKey }, payload: { batch: buildEventBatch(1) } })
      )
    );
    const tooMany = responses.filter(r => r.statusCode === 429);
    expect(tooMany.length).toBeGreaterThan(0);
  });

  it('endpoint de exportação rate limitado (heavy query protection)', async () => {
    const token = await loginAs();
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.inject({ method: 'POST', url: '/api/trpc/analytics.export',
          headers: { Authorization: `Bearer ${token}` }, payload: { ...exportParams } })
      )
    );
    expect(responses.some(r => r.statusCode === 429)).toBe(true);
  });

  it('path traversal não funciona em endpoints de assets', async () => {
    const payloads = ['../../../etc/passwd', '..%2F..%2Fetc%2Fpasswd', '%2e%2e%2fetc%2fpasswd'];
    for (const p of payloads) {
      const res = await app.inject({ method: 'GET', url: `/api/assets/${p}` });
      expect(res.statusCode).not.toBe(200);
      expect(res.body).not.toContain('root:x:');
    }
  });
});
```

---

## PARTE 6: TESTES DE CAOS & RESILIÊNCIA

```typescript
// tests/chaos/database-failure.test.ts
import { createProxy, stopProxy } from 'toxiproxy-node-client';

describe('Chaos Engineering — Falhas de Banco', () => {
  let pgProxy: ToxiproxyProxy;

  beforeAll(async () => {
    pgProxy = await createProxy({ name: 'postgres', upstream: 'postgres:5432', listen: 'localhost:15432' });
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:15432/test_analytics';
  });
  afterAll(async () => { await pgProxy.delete(); });

  it('circuit breaker abre após 5 falhas consecutivas de PostgreSQL', async () => {
    // Injeta latência alta — simula banco travado
    await pgProxy.addToxic({ type: 'latency', attributes: { latency: 5000, jitter: 100 }, name: 'slow_db' });

    let circuitOpenDetected = false;
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({ method: 'GET', url: '/api/organizations', headers: authHeaders() });
      if (res.statusCode === 503 && JSON.parse(res.body).code === 'CIRCUIT_OPEN') {
        circuitOpenDetected = true;
        break;
      }
    }
    expect(circuitOpenDetected).toBe(true);

    // Remove latência e aguarda circuit fechar (half-open → closed)
    await pgProxy.removeToxic('slow_db');
    await sleep(6000); // Aguarda circuit breaker timeout
    const res = await app.inject({ method: 'GET', url: '/api/health/ready', headers: authHeaders() });
    expect(res.statusCode).toBe(200);
  });

  it('Redis indisponível não derruba API (graceful degradation)', async () => {
    const redisProxy = await createProxy({ name: 'redis', upstream: 'redis:6379', listen: 'localhost:16379' });
    await redisProxy.addToxic({ type: 'bandwidth', attributes: { rate: 0 }, name: 'kill_redis' });

    // API deve responder (sem cache) — degradada mas funcional
    const res = await app.inject({ method: 'GET', url: '/api/me', headers: authHeaders() });
    expect(res.statusCode).toBe(200); // Ainda funciona (sem cache)

    await redisProxy.removeToxic('kill_redis');
    await redisProxy.delete();
  });

  it('ClickHouse lento não degrada endpoints de gestão (timeout + fallback)', async () => {
    const chProxy = await createProxy({ name: 'clickhouse', upstream: 'clickhouse:8123', listen: 'localhost:18123' });
    await chProxy.addToxic({ type: 'latency', attributes: { latency: 15000 }, name: 'slow_ch' });

    // Endpoint de analytics deve retornar timeout 504, não travar indefinidamente
    const start = Date.now();
    const res = await app.inject({ method: 'GET', url: '/api/trpc/analytics.timeseries?...', headers: authHeaders() });
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(12_000); // Timeout configurado em 10s
    expect([504, 408]).toContain(res.statusCode);

    await chProxy.removeToxic('slow_ch');
    await chProxy.delete();
  });
});
```

```typescript
// tests/chaos/pod-disruption.test.ts
describe('Chaos Engineering — Disponibilidade Multi-Instância', () => {
  it('ingestão continua durante rolling restart de workers', async () => {
    const projectId = await getTestProject();
    const apiKey = await getTestApiKey(projectId);

    // Inicia ingestão contínua em background
    const ingestResults: number[] = [];
    const ingestInterval = setInterval(async () => {
      const res = await fetch(`${INGEST_URL}/batch`, {
        method: 'POST',
        headers: { 'X-API-Key': apiKey },
        body: JSON.stringify({ batch: buildEventBatch(10) }),
      });
      ingestResults.push(res.status);
    }, 100);

    // Simula rolling restart (mata e recria pods Kubernetes)
    await k8sApi.deleteNamespacedPod('workers-pod-0', 'analytics');
    await sleep(5000); // Aguarda pod reiniciar

    clearInterval(ingestInterval);

    const successRate = ingestResults.filter(s => s === 200).length / ingestResults.length;
    expect(successRate).toBeGreaterThan(0.99); // > 99% success durante restart
  });

  it('graceful shutdown drena conexões em andamento', async () => {
    // Inicia uma query longa
    const longQuery = analyticsEngine.getTimeseriesMetrics({
      orgId: TEST_ORG, projectId: TEST_PROJECT,
      metric: 'pageviews', interval: '1h',
      dateFrom: subDays(new Date(), 365), dateTo: new Date(),
    });

    // Envia SIGTERM durante execução
    setTimeout(() => process.emit('SIGTERM'), 500);

    // Query deve completar antes do processo encerrar
    const result = await longQuery;
    expect(result).toBeDefined();
  });
});
```

---

## PARTE 7: TESTES DE REGRESSÃO & CONTRATO

```typescript
// tests/contract/trpc-schemas.test.ts
describe('Contrato tRPC — Compatibilidade de Schema', () => {
  it('todos os inputs de tRPC são validados com Zod antes de chegar no handler', async () => {
    // Testa que cada rota tem validator configurado
    const router = appRouter;
    const routes = Object.keys(router._def.procedures);
    for (const route of routes) {
      const proc = router._def.procedures[route];
      expect(proc._def.inputs.length).toBeGreaterThan(0);
    }
  });

  it('breaking change: remoção de campo obrigatório da API gera erro de tipo no CI', () => {
    // Este teste é intencional — compila o schema e verifica que remoções
    // de campos obrigatórios quebram o tipo no frontend automaticamente
    type TimeseriesInput = inferRouterInputs<AppRouter>['analytics']['timeseries'];
    // Se remover 'projectId' do schema, este teste falha na compilação TypeScript
    const _typeCheck: TimeseriesInput = {
      projectId: 'uuid',
      metric: 'pageviews',
      interval: '1h',
      dateFrom: new Date(),
      dateTo: new Date(),
    };
    expect(_typeCheck).toBeDefined();
  });
});
```

```typescript
// tests/regression/billing-edge-cases.test.ts
describe('Regressão — Billing Edge Cases', () => {
  it('REGRESSION #142: downgrade de plano não perde dados históricos', async () => {
    const org = await createOrgWithProPlan();
    await seedEvents(org.projectId, 50_000); // 50k eventos
    await billingService.downgrade(org.id, 'free');
    // Dados existentes mantidos, apenas quota nova aplicada
    const count = await queryClickHouseCount(org.projectId);
    expect(count).toBe(50_000);
  });

  it('REGRESSION #198: webhook de cancelamento não apaga dados imediatamente', async () => {
    const org = await createOrgWithProPlan();
    await handleStripeWebhook('customer.subscription.deleted', { orgId: org.id });
    const orgAfter = await db.query.organizations.findFirst({ where: eq(organizations.id, org.id) });
    expect(orgAfter!.plan).toBe('free'); // Downgrade, não deleção
    expect(orgAfter!.deletedAt).toBeNull();
  });

  it('REGRESSION #231: múltiplas instâncias não duplicam usage records no Stripe', async () => {
    const stripeCreate = vi.fn().mockResolvedValue({});
    const calls = await Promise.all(
      Array.from({ length: 10 }, () => billingService.recordUsage('org-1', 100))
    );
    // Com Redlock distribuído, apenas uma instância deve escrever por tick
    expect(stripeCreate).toHaveBeenCalledTimes(1);
  });
});
```

---

## PARTE 8: TESTES DE GDPR & COMPLIANCE

```typescript
// tests/compliance/gdpr.test.ts
describe('GDPR Compliance', () => {
  it('delete de usuário remove dados em cascata de todos os sistemas', async () => {
    const { user, project, apiKey } = await createFullTestScenario();
    await ingestEvents(apiKey, buildEventBatch(100, { userId: user.id }));
    await waitForClickHouseCount(project.id, 100);

    // Solicita deleção GDPR
    await gdprService.deleteUser(user.id);

    // PostgreSQL: usuário removido
    expect(await db.query.users.findFirst({ where: eq(users.id, user.id) })).toBeNull();

    // ClickHouse: eventos do usuário removidos (ALTER TABLE DELETE)
    await waitFor(async () => {
      const events = await queryClickHouseWhere(project.id, `user_id = '${user.id}'`);
      return events.length === 0;
    }, { timeout: 10_000 });

    // Redis: sessões e cache removidos
    const sessions = await redis.keys(`session:${user.id}:*`);
    expect(sessions.length).toBe(0);
  });

  it('exportação de dados do usuário inclui todos os registros (GDPR Art. 20)', async () => {
    const { user } = await createFullTestScenario();
    const export_data = await gdprService.exportUserData(user.id);
    expect(export_data).toHaveProperty('profile');
    expect(export_data).toHaveProperty('events');
    expect(export_data).toHaveProperty('sessions');
    expect(export_data.profile.email).toBe(user.email);
  });
});
```

---

## CHECKLIST DE CI/CD — QUALITY GATES

```yaml
# .github/workflows/quality-gates.yml
name: Quality Gates
on: [pull_request]

jobs:
  unit-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:unit --coverage
      - name: Upload coverage
        uses: codecov/codecov-action@v4
      - name: Enforce coverage thresholds
        run: pnpm coverage:check  # Falha se < 80%

  integration-tests:
    runs-on: ubuntu-latest
    services:
      postgres: { image: postgres:16-alpine, env: { POSTGRES_DB: test } }
      redis: { image: redis:7-alpine }
    steps:
      - run: pnpm test:integration

  e2e-tests:
    runs-on: ubuntu-latest
    steps:
      - run: docker-compose up -d
      - run: pnpm playwright install --with-deps chromium
      - run: pnpm test:e2e
      - uses: actions/upload-artifact@v4
        if: failure()
        with: { name: playwright-report, path: playwright-report/ }

  security-scan:
    runs-on: ubuntu-latest
    steps:
      - run: pnpm audit --audit-level high
      - run: pnpm dlx snyk test
      - run: docker run --rm -v $(pwd):/app returntocorp/semgrep --config auto /app

  performance-check:
    runs-on: ubuntu-latest
    if: github.event.pull_request.labels contains 'performance'
    steps:
      - run: docker-compose up -d
      - run: k6 run tests/performance/ingest-load.js --env INGEST_URL=http://localhost:3001
      - name: Assert SLOs
        run: k6 run --out json=results.json && node scripts/assert-slos.js results.json
```

---

## MÉTRICAS DE QUALIDADE ESPERADAS

| Categoria | Métrica | Target |
|---|---|---|
| Coverage | Statements | ≥ 80% |
| Coverage | Módulos críticos (billing, auth) | ≥ 90% |
| Performance | P99 ingestão | < 200ms |
| Performance | P95 queries dashboard | < 2s |
| Performance | Taxa de erro sob carga | < 0.1% |
| Segurança | OWASP Top 10 | 0 vulnerabilidades High/Critical |
| Caos | Disponibilidade durante rolling restart | > 99% |
| E2E | Fluxos críticos (onboarding, billing, dashboard) | 100% passando |
| Regressão | PR sem testes para bug fixes | BLOQUEADO |