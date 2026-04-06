# PROMPT DE DESENVOLVIMENTO — PLATAFORMA SAAS ANALYTICS EM TEMPO REAL
## Nível: Top 1% Elite Internacional

---

## CONTEXTO GERAL DO SISTEMA

Você é um engenheiro de software sênior nível Staff/Principal com expertise em sistemas distribuídos, arquitetura de dados em tempo real e plataformas SaaS multi-tenant de alta disponibilidade. Você deve construir uma plataforma de analytics SaaS production-grade do zero, com foco absoluto em: escalabilidade horizontal, observabilidade completa, segurança por design e experiência de desenvolvedor de classe mundial.

**Missão:** Construir uma plataforma white-label de analytics em tempo real onde clientes finais enviam eventos via SDK embeddable, consultam dados via OLAP em tempo real, configuram alertas, gerenciam billing por uso e operam com controle granular de permissões (RBAC).

---

## STACK TECNOLÓGICA OBRIGATÓRIA

### Frontend
- **Framework:** Next.js 14+ com App Router e React Server Components
- **Linguagem:** TypeScript 5.x strict mode (`"strict": true`, `"noUncheckedIndexedAccess": true`)
- **API Layer:** tRPC v11 com Zod para validação end-to-end type-safe
- **Estilização:** Tailwind CSS + Radix UI (componentes headless acessíveis)
- **Gráficos:** Recharts + custom D3.js para visualizações complexas
- **Estado global:** Zustand para estado cliente + TanStack Query para server state
- **Forms:** React Hook Form + Zod resolvers
- **Testes FE:** Vitest + React Testing Library + Playwright (E2E)

### Backend
- **Runtime:** Node.js 20 LTS com TypeScript
- **Framework HTTP:** Fastify v4 (não Express — performance crítica)
- **ORM:** Drizzle ORM (type-safe, sem overhead de runtime)
- **Banco OLTP:** PostgreSQL 16 com pgvector para features futuras
- **Banco OLAP:** ClickHouse 23.x (queries analíticas em tempo real)
- **Cache/Sessions:** Redis 7.x (Upstash em produção)
- **Queue/Jobs:** BullMQ + Redis
- **Autenticação:** Lucia Auth v3 ou Auth.js v5 com JWT + refresh tokens
- **Emails:** Resend + React Email
- **Billing:** Stripe + Stripe Webhooks com idempotência garantida
- **Testes BE:** Vitest + Supertest + Testcontainers

### Infraestrutura
- **Monorepo:** Turborepo com workspaces pnpm
- **Containers:** Docker + Docker Compose (dev) + Kubernetes (prod)
- **CI/CD:** GitHub Actions com cache de dependências e paralelização
- **IaC:** Terraform para recursos de nuvem
- **Observabilidade:** OpenTelemetry → Grafana Cloud (métricas + traces + logs)
- **CDN/Edge:** Cloudflare Workers para SDK de ingestão (< 5ms latência global)
- **Object Storage:** AWS S3 / Cloudflare R2 para exports e assets
- **Secrets:** HashiCorp Vault ou Doppler

---

## ESTRUTURA DO MONOREPO

```
/
├── apps/
│   ├── web/                    # Next.js dashboard principal
│   ├── api/                    # Fastify API server
│   ├── ingest/                 # Cloudflare Worker (edge ingestão de eventos)
│   └── workers/                # BullMQ workers (jobs assíncronos)
├── packages/
│   ├── db/                     # Drizzle schema, migrations, seeds
│   ├── sdk/                    # SDK TypeScript embeddable (browser + node)
│   ├── ui/                     # Design system (Radix + Tailwind)
│   ├── config/                 # ESLint, TSConfig, Tailwind configs compartilhados
│   ├── trpc/                   # Definições tRPC compartilhadas
│   └── analytics-engine/       # Core de queries ClickHouse
├── infrastructure/
│   ├── terraform/
│   ├── kubernetes/
│   └── docker/
├── scripts/
│   ├── seed.ts
│   ├── migrate.ts
│   └── backfill.ts
├── turbo.json
├── pnpm-workspace.yaml
└── docker-compose.yml
```

---

## DOMÍNIOS DO SISTEMA — IMPLEMENTAÇÃO DETALHADA

### DOMÍNIO 1: MULTI-TENANCY & ISOLAMENTO

**Modelo de isolamento:** Row-Level Security (RLS) no PostgreSQL por `organization_id`.

```typescript
// packages/db/schema/organizations.ts
export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: varchar('slug', { length: 63 }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  plan: planEnum('plan').notNull().default('free'),
  stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
  stripeSubscriptionId: varchar('stripe_subscription_id', { length: 255 }),
  billingEmail: varchar('billing_email', { length: 255 }).notNull(),
  settings: jsonb('settings').$type<OrganizationSettings>().notNull().default({}),
  monthlyEventQuota: integer('monthly_event_quota').notNull().default(100_000),
  retentionDays: integer('retention_days').notNull().default(30),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  deletedAt: timestamp('deleted_at'),
});

// OBRIGATÓRIO: RLS policy em TODAS as tabelas com organization_id
// packages/db/migrations/001_rls_policies.sql
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON projects
  USING (organization_id = current_setting('app.current_org_id')::uuid);
```

**Middleware de contexto por tenant:**
```typescript
// apps/api/src/middleware/tenant.ts
export const tenantMiddleware = async (req: FastifyRequest, reply: FastifyReply) => {
  const orgId = req.user?.organizationId;
  if (!orgId) throw new UnauthorizedError('Missing organization context');
  
  // Injeta no contexto da conexão PG
  await req.db.execute(sql`SELECT set_config('app.current_org_id', ${orgId}, true)`);
  
  // Valida quota de eventos
  const usage = await usageService.getCurrentMonthUsage(orgId);
  req.tenantContext = { orgId, usage };
};
```

---

### DOMÍNIO 2: INGESTÃO DE EVENTOS (EDGE)

**Requisito:** < 5ms P99 globalmente. Usar Cloudflare Workers com escrita em batch para ClickHouse via HTTP API.

```typescript
// apps/ingest/src/index.ts
interface IncomingEvent {
  type: string;
  properties: Record<string, unknown>;
  timestamp?: string;
  anonymousId?: string;
  userId?: string;
  context?: EventContext;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return corsResponse();
    
    const apiKey = request.headers.get('X-API-Key');
    const project = await validateApiKey(apiKey, env);
    if (!project) return new Response('Unauthorized', { status: 401 });
    
    // Rate limiting por API key via Cloudflare KV
    const rateLimitResult = await checkRateLimit(project.id, env);
    if (!rateLimitResult.allowed) {
      return new Response('Rate limit exceeded', { 
        status: 429,
        headers: { 'Retry-After': String(rateLimitResult.retryAfter) }
      });
    }
    
    const body = await request.json<{ batch?: IncomingEvent[]; event?: IncomingEvent }>();
    const events = normalizeEventBatch(body, project);
    
    // Enriquecimento de contexto (geo, device, etc.)
    const enriched = events.map(e => enrichEvent(e, request, project));
    
    // Escreve em ClickHouse via HTTP API (fire-and-forget com retry)
    await env.INGEST_QUEUE.sendBatch(enriched.map(e => ({ body: e })));
    
    return new Response(JSON.stringify({ received: enriched.length }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() }
    });
  }
};
```

**Schema ClickHouse para eventos:**
```sql
-- packages/analytics-engine/schema/events.sql
CREATE TABLE events (
  organization_id     UUID,
  project_id          UUID,
  event_id            UUID DEFAULT generateUUIDv4(),
  event_type          LowCardinality(String),
  anonymous_id        String,
  user_id             Nullable(String),
  session_id          Nullable(String),
  
  -- Propriedades do evento (indexadas separadamente)
  properties          String CODEC(ZSTD(3)),
  
  -- Contexto enriquecido
  country_code        LowCardinality(FixedString(2)),
  city               LowCardinality(String),
  browser            LowCardinality(String),
  browser_version    String,
  os                 LowCardinality(String),
  device_type        LowCardinality(Enum8('desktop'=1,'mobile'=2,'tablet'=3,'bot'=4,'unknown'=5)),
  referrer           String CODEC(ZSTD(3)),
  url                String CODEC(ZSTD(3)),
  
  -- Timestamps
  received_at        DateTime64(3, 'UTC'),
  event_at           DateTime64(3, 'UTC'),
  
  -- Particionamento e indexação
  INDEX idx_user_id user_id TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_event_type event_type TYPE set(100) GRANULARITY 1
  
) ENGINE = MergeTree()
PARTITION BY (toYYYYMM(event_at))
ORDER BY (organization_id, project_id, event_at, event_type)
TTL event_at + INTERVAL 90 DAY DELETE
SETTINGS index_granularity = 8192;

-- Tabela materializada para métricas por hora (performance de dashboard)
CREATE MATERIALIZED VIEW events_hourly_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (organization_id, project_id, hour, event_type, country_code, device_type)
AS SELECT
  organization_id,
  project_id,
  toStartOfHour(event_at) AS hour,
  event_type,
  country_code,
  device_type,
  count() AS event_count,
  uniqCombined(user_id) AS unique_users,
  uniqCombined(anonymous_id) AS unique_visitors,
  uniqCombined(session_id) AS sessions
FROM events
GROUP BY 1, 2, 3, 4, 5, 6;
```

---

### DOMÍNIO 3: SDK EMBEDDABLE

```typescript
// packages/sdk/src/index.ts
export class Analytics {
  private readonly config: Required<AnalyticsConfig>;
  private queue: EventPayload[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly MAX_BATCH_SIZE = 50;
  private readonly FLUSH_INTERVAL_MS = 3_000;

  constructor(config: AnalyticsConfig) {
    this.config = {
      flushInterval: this.FLUSH_INTERVAL_MS,
      maxBatchSize: this.MAX_BATCH_SIZE,
      debug: false,
      ...config
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.flushSync());
    }
  }

  track(event: string, properties?: Record<string, unknown>): void {
    this.enqueue({ type: 'track', event, properties: properties ?? {}, timestamp: new Date().toISOString() });
  }

  identify(userId: string, traits?: Record<string, unknown>): void {
    this.enqueue({ type: 'identify', userId, traits: traits ?? {}, timestamp: new Date().toISOString() });
  }

  page(name?: string, properties?: Record<string, unknown>): void {
    this.enqueue({ type: 'page', name, properties: { url: window.location.href, referrer: document.referrer, ...properties }, timestamp: new Date().toISOString() });
  }

  private enqueue(payload: EventPayload): void {
    this.queue.push(payload);
    if (this.queue.length >= this.config.maxBatchSize) this.flush();
    else this.scheduleFlush();
  }

  async flush(): Promise<void> {
    if (this.queue.length === 0) return;
    const batch = this.queue.splice(0, this.config.maxBatchSize);
    
    try {
      await fetch(`${this.config.endpoint}/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': this.config.apiKey },
        body: JSON.stringify({ batch }),
        keepalive: true
      });
    } catch (error) {
      // Retry logic: reinsere no início da fila
      this.queue.unshift(...batch);
      if (this.config.debug) console.error('[Analytics] Flush failed:', error);
    }
  }

  private flushSync(): void {
    if (this.queue.length === 0) return;
    navigator.sendBeacon(`${this.config.endpoint}/batch`, JSON.stringify({ batch: this.queue }));
    this.queue = [];
  }
}
```

---

### DOMÍNIO 4: QUERIES OLAP & ANALYTICS ENGINE

```typescript
// packages/analytics-engine/src/queries.ts
export class AnalyticsEngine {
  constructor(private readonly ch: ClickHouseClient) {}

  async getTimeseriesMetrics(params: TimeseriesParams): Promise<TimeseriesResult[]> {
    const { orgId, projectId, metric, interval, dateFrom, dateTo, filters } = params;
    
    const granularity = this.getGranularity(interval, dateFrom, dateTo);
    const filterClause = this.buildFilterClause(filters);
    
    // Usa MV para queries de mais de 1 hora atrás (performance)
    const table = this.shouldUseMV(dateFrom) ? 'events_hourly_mv' : 'events';
    
    const query = `
      SELECT
        toStartOf${granularity}(${table === 'events_hourly_mv' ? 'hour' : 'event_at'}) AS period,
        ${this.getMetricExpression(metric, table)} AS value
      FROM ${table}
      WHERE
        organization_id = {orgId: UUID}
        AND project_id = {projectId: UUID}
        AND ${table === 'events_hourly_mv' ? 'hour' : 'event_at'} BETWEEN {dateFrom: DateTime64} AND {dateTo: DateTime64}
        ${filterClause}
      GROUP BY period
      ORDER BY period ASC
      WITH FILL
        FROM toStartOf${granularity}({dateFrom: DateTime64})
        TO toStartOf${granularity}({dateTo: DateTime64})
        STEP INTERVAL 1 ${granularity}
    `;
    
    const result = await this.ch.query({
      query,
      query_params: { orgId, projectId, dateFrom, dateTo },
      format: 'JSONEachRow',
      clickhouse_settings: {
        max_execution_time: 10,
        read_overflow_mode: 'throw'
      }
    });
    
    return result.json<TimeseriesResult[]>();
  }

  async getFunnelConversion(params: FunnelParams): Promise<FunnelResult> {
    // Funnel analysis com window functions do ClickHouse
    const stepsQuery = params.steps
      .map((step, i) => `countIf(step >= ${i + 1}) AS step_${i + 1}_count`)
      .join(',\n        ');
    
    const query = `
      WITH funnel_data AS (
        SELECT
          anonymous_id,
          windowFunnel(86400)(
            event_at,
            ${params.steps.map(s => `event_type = '${s.event}'`).join(',\n            ')}
          ) AS step
        FROM events
        WHERE
          organization_id = {orgId: UUID}
          AND project_id = {projectId: UUID}
          AND event_at BETWEEN {dateFrom: DateTime64} AND {dateTo: DateTime64}
          AND event_type IN ({steps: Array(String)})
        GROUP BY anonymous_id
      )
      SELECT
        ${stepsQuery}
      FROM funnel_data
    `;
    
    return this.ch.query({ query, query_params: { ...params, steps: params.steps.map(s => s.event) }, format: 'JSON' }).then(r => r.json());
  }
}
```

---

### DOMÍNIO 5: BILLING & METERING

```typescript
// apps/api/src/services/billing.ts
export class BillingService {
  // CRÍTICO: Stripe Webhooks com idempotência garantida
  async handleWebhook(rawBody: Buffer, signature: string): Promise<void> {
    const event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    
    // Idempotência: registra event_id antes de processar
    const alreadyProcessed = await db.query.stripeWebhookEvents.findFirst({
      where: eq(stripeWebhookEvents.stripeEventId, event.id)
    });
    if (alreadyProcessed) return; // Skip duplicata
    
    await db.transaction(async (tx) => {
      await tx.insert(stripeWebhookEvents).values({ stripeEventId: event.id, type: event.type });
      await this.processEvent(event, tx);
    });
  }

  // Metering: contagem de eventos para billing usage-based
  async recordUsage(orgId: string, eventCount: number): Promise<void> {
    const org = await this.getOrganizationWithSubscription(orgId);
    if (!org.stripeSubscriptionItemId) return;
    
    await stripe.subscriptionItems.createUsageRecord(
      org.stripeSubscriptionItemId,
      { quantity: eventCount, action: 'increment', timestamp: Math.floor(Date.now() / 1000) }
    );
    
    // Atualiza contador local (Redis) para dashboard
    await redis.incrby(`usage:${orgId}:${getCurrentMonth()}`, eventCount);
  }

  async checkAndEnforceQuota(orgId: string): Promise<QuotaStatus> {
    const [usage, quota] = await Promise.all([
      redis.get<number>(`usage:${orgId}:${getCurrentMonth()}`),
      this.getMonthlyQuota(orgId)
    ]);
    
    const current = usage ?? 0;
    const percentage = (current / quota) * 100;
    
    if (percentage >= 100) return { status: 'exceeded', current, quota };
    if (percentage >= 80) {
      await this.sendQuotaWarningEmail(orgId, percentage);
      return { status: 'warning', current, quota };
    }
    return { status: 'ok', current, quota };
  }
}
```

---

### DOMÍNIO 6: RBAC — CONTROLE DE ACESSO GRANULAR

```typescript
// packages/db/schema/permissions.ts
export const roleEnum = pgEnum('role', ['owner', 'admin', 'editor', 'viewer', 'billing']);

// Permissões específicas por recurso
export const PERMISSIONS = {
  'project:create': ['owner', 'admin'],
  'project:delete': ['owner'],
  'project:read': ['owner', 'admin', 'editor', 'viewer'],
  'analytics:read': ['owner', 'admin', 'editor', 'viewer'],
  'analytics:export': ['owner', 'admin', 'editor'],
  'api_key:manage': ['owner', 'admin'],
  'billing:manage': ['owner', 'billing'],
  'member:invite': ['owner', 'admin'],
  'member:remove': ['owner'],
  'alert:manage': ['owner', 'admin', 'editor'],
} as const;

export type Permission = keyof typeof PERMISSIONS;

// Middleware de verificação
export const requirePermission = (permission: Permission) => async (req: FastifyRequest) => {
  const userRole = req.user?.role;
  const allowed = PERMISSIONS[permission] as readonly string[];
  if (!userRole || !allowed.includes(userRole)) {
    throw new ForbiddenError(`Permission denied: ${permission}`);
  }
};
```

---

### DOMÍNIO 7: ALERTAS & NOTIFICAÇÕES

```typescript
// apps/workers/src/jobs/alert-evaluation.ts
// Job executado a cada 5 minutos via BullMQ
export const evaluateAlertsJob = async (job: Job<AlertEvaluationJobData>) => {
  const alerts = await db.query.alerts.findMany({
    where: and(
      eq(alerts.isActive, true),
      lte(alerts.nextEvaluationAt, new Date())
    ),
    with: { project: { with: { organization: true } } }
  });
  
  await Promise.allSettled(alerts.map(async (alert) => {
    try {
      const currentValue = await analyticsEngine.evaluateAlertCondition(alert);
      const triggered = evaluateCondition(currentValue, alert.operator, alert.threshold);
      
      if (triggered && alert.status !== 'triggered') {
        await Promise.all([
          db.update(alertsTable).set({ status: 'triggered', lastTriggeredAt: new Date() }).where(eq(alertsTable.id, alert.id)),
          notificationService.send(alert, currentValue)
        ]);
      } else if (!triggered && alert.status === 'triggered') {
        await db.update(alertsTable).set({ status: 'ok' }).where(eq(alertsTable.id, alert.id));
      }
      
      // Agenda próxima avaliação
      await db.update(alertsTable)
        .set({ nextEvaluationAt: addMinutes(new Date(), alert.intervalMinutes) })
        .where(eq(alertsTable.id, alert.id));
        
    } catch (error) {
      logger.error({ alertId: alert.id, error }, 'Alert evaluation failed');
    }
  }));
};
```

---

### DOMÍNIO 8: OBSERVABILIDADE FULL-STACK

```typescript
// apps/api/src/telemetry/index.ts
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { PrometheusExporter } from '@opentelemetry/exporter-prometheus';

const sdk = new NodeSDK({
  serviceName: 'analytics-api',
  traceExporter: new OTLPTraceExporter({ url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT }),
  metricReader: new PrometheusExporter({ port: 9464 }),
  instrumentations: [
    new FastifyInstrumentation(),
    new PgInstrumentation({ enhancedDatabaseReporting: true }),
    new RedisInstrumentation(),
    new HttpInstrumentation(),
  ],
});

// Custom metrics
export const metrics = {
  eventsIngested: meter.createCounter('events.ingested', { description: 'Total events ingested' }),
  queryDuration: meter.createHistogram('analytics.query.duration', { unit: 'ms' }),
  activeOrganizations: meter.createObservableGauge('organizations.active'),
  quotaExceeded: meter.createCounter('quota.exceeded'),
};

// SLO: p99 query time < 2s, availability > 99.9%
```

---

## REGRAS NÃO NEGOCIÁVEIS DE QUALIDADE

### Segurança
- Nunca expor `organization_id` ou IDs internos em URLs públicas — use slugs ou UUIDs v4
- API Keys sempre hasheadas com bcrypt/argon2 antes de persistir (store apenas o hash)
- Todos os inputs validados com Zod antes de qualquer operação de DB
- Headers de segurança obrigatórios: CSP, HSTS, X-Frame-Options, X-Content-Type-Options
- Rate limiting por IP + por API Key em todas as rotas
- CSRF protection em todas as mutations via tRPC
- Sanitização de todas as queries ClickHouse contra SQL injection via parameterized queries
- Secrets nunca em variáveis de ambiente hardcoded — usar vault/doppler

### Performance
- Todas as queries PostgreSQL devem ter plano de execução analisado (`EXPLAIN ANALYZE`)
- Índices obrigatórios: `(organization_id, created_at)` em todas as tabelas principais
- N+1 queries são proibidas — usar DataLoader pattern ou joins explícitos
- ClickHouse queries com timeout máximo de 10 segundos — sempre com `max_execution_time`
- Redis cache obrigatório para: sessões, API keys, quotas, dados de org settings
- Paginação cursor-based (keyset) em todas as listagens — nunca OFFSET para datasets grandes
- Compressão gzip/brotli em todas as respostas HTTP > 1KB

### Confiabilidade
- Toda operação crítica (billing, quota) dentro de transação de banco
- Stripe webhooks com idempotência garantida e retry automático
- Circuit breaker implementado para chamadas a serviços externos
- Graceful shutdown implementado em todos os serviços (drain connections antes de encerrar)
- Health checks: `/health` (liveness) e `/health/ready` (readiness) em todos os serviços

### Developer Experience
- Todos os erros com códigos semânticos únicos: `{ code: 'QUOTA_EXCEEDED', message: '...', details: {} }`
- OpenAPI spec gerada automaticamente via Fastify + Zod
- Migrations reversíveis — todo `up` tem `down` correspondente
- Seed data realística para desenvolvimento local
- `docker-compose up` deve subir ambiente completo em < 2 minutos

### Qualidade de Código
- Coverage mínimo: 80% statements, 70% branches, 90% críticos (billing, auth, quota)
- Nenhum `any` implícito em TypeScript
- Commits no padrão Conventional Commits com CI que valida
- Pre-commit hooks: eslint, prettier, type-check, vitest --changed
- Todos os tipos de request/response exportados do pacote `trpc` para reuso no FE

---

## ENTREGÁVEIS ESPERADOS

1. Monorepo funcional com todos os apps e packages configurados
2. Schema completo de banco (PostgreSQL + ClickHouse) com migrations
3. SDK TypeScript publicável com tipos completos e documentação JSDoc
4. Dashboard funcional com: overview, funnel, retention, heatmap, tabela de eventos
5. Sistema de billing completo com Stripe (plans, usage metering, invoices)
6. Sistema de alertas com evaluação assíncrona e notificações por email/webhook
7. RBAC completo com invite flow por email
8. Pipeline de CI/CD completo com quality gates
9. Documentação de API gerada automaticamente
10. Runbook de operações (deploy, rollback, incident response)

---

## CRITÉRIOS DE ACEITAÇÃO FINAIS

- [ ] Dashboard carrega dados em < 800ms (P95) para datasets de 10M eventos
- [ ] Ingestão processa > 50.000 eventos/segundo sem perda
- [ ] Zero downtime deploys via rolling update no Kubernetes
- [ ] Auditoria completa de acesso (quem fez o quê e quando)
- [ ] Compliance GDPR: delete de dados de usuário em cascata funcionando
- [ ] Multi-região: dados replicados em pelo menos 2 regiões
- [ ] Disaster Recovery: RTO < 1h, RPO < 5min documentados e testados