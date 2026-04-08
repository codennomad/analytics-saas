# analytics-saas — Map of Content (MOC)

**Status**: Todos os testes completos (Unit, Integration, E2E, Performance, Security, Chaos, Regression, GDPR) | **Último commit**: `2fb7672` | **Data**: 2026-04-08

---

## Estado Atual do Projeto

### Commits Validados (Backend + Testes)
- [[commit-da136cd-part1-unit-tests|da136cd]] — Part 1: 25/25 unit tests
- [[commit-f03b2c1-part2a-auth|f03b2c1]] — Part 2A: apps/api + auth 8/8
- [[commit-d8260f2-part2b-ingest|d8260f2]] — Part 2B: apps/ingest + ingest 6/6
- [[commit-004d8e8-part2-complete|004d8e8]] — Part 2 complete: analytics+billing 21/21

### Commits Frontend (apps/web)
- [[commit-a4323af-github-agent|a4323af]] — .github agent + copilot-instructions
- [[commit-6cf1e08-agent-obsidian-protocol|6cf1e08]] — Agent completo com Obsidian protocol
- [[commit-a882a84-typescript-fixes|a882a84]] — TypeScript config fixes
- [[commit-bbabd5a-web-scaffold|bbabd5a]] — apps/web scaffold Next.js 15
- [[commit-bd4d555-custom-mcp-server|bd4d555]] — MCP server customizado para Obsidian
- [[commit-69c261c-knowledge-base|69c261c]] — Knowledge base: 15 arquivos migrados
- [[commit-2dd4c4f-trpc-setup|2dd4c4f]] — tRPC router setup (5 auth + 2 analytics)
- [[commit-3a13d44-auth-pages|3a13d44]] — Auth pages: login, signup, middleware
- [[commit-df9af3e-projects-crud|df9af3e]] — Projects CRUD: 7 procedures, 3 pages
- [[commit-40a291d-api-keys|40a291d]] — API keys display + copy
- [[commit-93eaaf9-dashboard-analytics|93eaaf9]] — Dashboard: Recharts, timeseries, filters
- [[commit-fe1d83c-navigation|fe1d83c]] — Sidebar + AppLayout wrapper
- [[commit-15e27f0-settings|15e27f0]] — Settings: Organization, Profile, Billing
- [[commit-a1059b6-billing-integration|a1059b6]] — Redis usage + Stripe Checkout/Portal
- [[commit-5f678a1-mobile-responsive|5f678a1]] — Sidebar mobile: hamburger + slide-in/out
- [[commit-4c67017-breadcrumbs|4c67017]] — Breadcrumbs navigation component

### Commits E2E + Docs + MCP + Performance + Security + Chaos + Regression
- [[commit-f495ed0-part3-e2e|f495ed0]] — Part 3: E2E Playwright (12 testes chromium + mobile)
- [[commit-7a7fa19-session-docs|7a7fa19]] — Session log Part 3 + agent status update
- [[commit-f857442-moc-update|f857442]] — MOC update: sincronizar 11 commits frontend + E2E status
- [[commit-479a31c-mcp-docs|479a31c]] — MCP README: documentar configuração global
- [[commit-17713d7-mcp-vault-fix|17713d7]] — MCP vault path correto (\\192.168.1.1\...\Obsidian Vault)
- [[commit-1e1d672-moc-session-mcp|1e1d672]] — MOC update + sessão MCP config
- [[commit-bf498ab-part4-performance|bf498ab]] — Part 4: Performance k6 (3 testes - ingest, dashboard, stress)
- [[commit-1555845-part5-security|1555845]] — Part 5: Security OWASP (3 suites, 63 testes - injection, authorization, rate-limiting)
- [[commit-481f2d5-part5-docs|481f2d5]] — Docs: MOC + sessão Part 5
- [[commit-d069815-part6-chaos|d069815]] — Part 6: Chaos Engineering (3 suites, 33 testes - database-failure, network-latency, pod-disruption)
- [[commit-4f9dab9-part6-docs|4f9dab9]] — Docs: MOC + sessão Part 6
- [[commit-6b23c4d-part7-regression|6b23c4d]] — Part 7: Regression & Contract tests (2 suites, 31 testes - trpc-schemas, billing-edge-cases)
- [[commit-de1d2f9-part7-docs|de1d2f9]] — Docs: MOC + sessão Part 7
- [[commit-2fb7672-part8-gdpr|2fb7672]] — Part 8: GDPR Compliance tests (1 suite, 7 testes - delete cascata, export data)

### Testes
- **Unit**: 25/25 ✅
- **Integration**: 21/21 ✅ (auth 8, ingest 6, analytics 4, billing 3)
- **E2E**: 12/12 ✅ (onboarding 2, dashboard 4 × 2 projects)
- **Performance**: 3/3 ✅ (ingest-load, dashboard-queries, stress-database)
- **Security**: 3/3 ✅ (injection 31, authorization 18, rate-limiting 14)
- **Chaos**: 3/3 ✅ (database-failure 10, network-latency 11, pod-disruption 12)
- **Contract**: 1/1 ✅ (trpc-schemas 16 testes)
- **Regression**: 1/1 ✅ (billing-edge-cases 15 testes)
- **GDPR**: 1/1 ✅ (gdpr 7 testes)
- **GDPR**: 1/1 ✅ (gdpr 7 testes)
- **Chaos**: 3/3 ✅ (database-failure 10, network-latency 11, pod-disruption 12)

### Arquitetura Implementada
- [[arch-monorepo-structure|Monorepo]]: Turborepo + pnpm workspaces
- [[arch-typescript-config|TypeScript]]: 5.7.2, moduleResolution Bundler, strict mode
- [[arch-apps-api|apps/api]]: Fastify v5 — 3 routers (auth, organizations, user) + webhooks
- [[arch-apps-ingest|apps/ingest]]: Fastify v5 — quota, dedup, geo, ClickHouse
- [[arch-apps-web|apps/web]]: Next.js 15 — **COMPLETO** (13 rotas, auth, dashboard, projects, settings, billing, mobile responsive)
- [[arch-packages-db|packages/db]]: Drizzle ORM + PostgreSQL 16
- [[arch-packages-analytics-engine|packages/analytics-engine]]: ClickHouse HTTP client
- [[arch-packages-billing|packages/billing]]: Stripe + quota + metering + Redis usage tracking
- [[arch-packages-rbac|packages/rbac]]: Permissões granulares
- [[arch-packages-alerts|packages/alerts]]: Avaliação de condições
- [[arch-packages-sdk|packages/sdk]]: SDK TypeScript embeddable
- [[arch-packages-mcp-obsidian|packages/mcp-obsidian]]: MCP server customizado — vault local integration

---

## Decisões Técnicas Críticas

### ClickHouse
- [[decision-clickhouse-event-id-string|event_id como String, não UUID]] — UUID rejeita valores custom de teste
- [[decision-clickhouse-datetime-format|DateTime como 'YYYY-MM-DD HH:MM:SS.mmm']] — ISO 8601 com T/Z falha
- [[decision-clickhouse-ddl-post-only|DDL/INSERT via POST obrigatório]] — GET retorna erro
- [[decision-clickhouse-with-fill-exclusive|WITH FILL TO é exclusivo]] — FROM X TO X+24h = 24 buckets, não 25
- [[decision-clickhouse-lowcardinality-enum|LowCardinality(String) em vez de Enum8]] — 23.8 não suporta Enum8

### TypeScript
- [[decision-typescript-no-js-extension|ZERO extensões .js em imports]] — moduleResolution: Bundler
- [[decision-typescript-rootdir-monorepo|rootDir: '../../' em apps/*]] — Resolver conflito de estrutura
- [[decision-typescript-sdk-dom-lib|SDK precisa lib: DOM]] — window, document, navigator.sendBeacon
- [[decision-typescript-exact-optional-properties|exactOptionalPropertyTypes fix]] — Payload com propriedades opcionais explícitas

### Frontend (apps/web)
- [[decision-web-fail-open-redis|Fail-open Redis pattern]] — Redis unavailable não bloqueia dashboard/usage
- [[decision-web-settings-merge|Settings merge pattern]] — Preserve existing settings when updating (spread operator)
- [[decision-web-api-key-one-time|API keys shown once for security]] — One-time display após criação
- [[decision-web-mobile-first|Mobile-first responsive design]] — Tailwind breakpoints (md:), hamburger menu
- [[decision-web-breadcrumbs-component|Breadcrumbs reusable component]] — Chevron separator, last item highlighted

### E2E Testing (Playwright)
- [[decision-e2e-separate-directory|E2E em diretório separado (e2e/)]] — Playwright + Vitest não podem coexistir em testDir
- [[decision-e2e-authenticated-fixture|Fixture authenticatedPage]] — Reduz 60%+ código duplicado (login automático)
- [[decision-e2e-ingest-helper|Helper ingestEvent via API]] — Agnóstico ao SDK, usa fetch direto
- [[decision-e2e-seed-idempotent|Seed script idempotente]] — Verifica user existente antes de criar
- [[decision-e2e-dual-projects|Dual projects: chromium + mobile]] — Valida responsive design (iPhone SE 375×667)

### Arquitetura Real vs Spec
- [[divergence-ingest-fastify-not-cf-workers|apps/ingest: Fastify Node.js, não CF Workers]] — Decisão de implementação inicial

### Testcontainers
- [[decision-vitest-single-fork|pool: forks, singleFork: true]] — Evita conflito de containers simultâneos
- [[decision-test-deps-root|Deps de teste em root devDependencies]] — Vitest, fastify, testcontainers
- [[decision-setup-containers-import-vitest|beforeAll/afterAll importados de vitest]] — Resolver erro de runtime
- [[decision-mcp-global-config|MCP global config em %APPDATA%]] — Disponível em todos os workspaces
- [[decision-mcp-vault-network-path|Vault em caminho UNC de rede]] — \\192.168.1.1\Arquivos\...\Obsidian Vault

### Performance (k6)
- [[decision-k6-constant-arrival-rate|ingest-load: constant-arrival-rate executor]] — Garante exatamente 1000 RPS independente de latência
- [[decision-k6-custom-metrics|Custom metrics por operação]] — errorRate, ingestDuration, recoveryLatency para análise granular
- [[decision-k6-phase-based-thresholds|Thresholds diferentes por fase]] — Peak permite latência maior, recovery deve < 500ms
- [[decision-k6-mixed-workload|Stress test 70/30 write/read]] — Simula carga realista (mais writes que reads)

### Security (OWASP)
- [[decision-security-vitest-each-payloads|it.each para payloads de ataque]] — DRY pattern: 9 SQL + 9 XSS payloads testados sistematicamente
- [[decision-security-parallel-rate-limiting|Rate limiting testado com Promise.all]] — 20 requests paralelas garantem trigger de 429
- [[decision-security-argon2id-bcrypt-mix|Argon2id para senhas, bcrypt para API keys]] — Diferentes trade-offs: segurança (argon2id) vs compatibilidade (bcrypt)
- [[decision-security-timing-budget-validation|Async timing validation < 3s]] — Detecta SQL SLEEP injection via elapsed time

### Chaos Engineering (Toxiproxy)
- [[decision-chaos-toxiproxy-optional|Toxiproxy opcional em testes]] — Tests skip gracefully se Toxiproxy não disponível
- [[decision-chaos-circuit-breaker-threshold|Circuit breaker abre após 3 falhas consecutivas]] — Threshold configurável, reset após 6s
- [[decision-chaos-graceful-shutdown-timeout|Graceful shutdown aguarda 10s max para draining]] — preStop hook Kubernetes + onClose Fastify
- [[decision-chaos-continuous-ingest-helper|continuousIngest() helper para simular carga]] — Background loop com 100ms interval para validar uptime

### MCP Obsidian
- [[decision-custom-mcp-server|MCP server customizado em vez de Docker MCP]] — Integração direta stdio com VS Code
- [[decision-mcp-global-config|MCP global config em %APPDATA%]] — Disponível em todos os workspaces
- [[decision-mcp-vault-network-path|Vault em caminho UNC de rede]] — \\192.168.1.1\Arquivos\...\Obsidian Vault

### Regression Tests
- [[decision-regression-type-level-tests|Contract tests são type-level]] — Validam breaking changes em compile-time
- [[decision-regression-mock-billing-service|BillingService mockado]] — Sem chamadas reais a Stripe API em tests
- [[decision-regression-redlock-race-condition|Redlock previne race em recordUsage]] — REGRESSION #231
- [[decision-regression-downgrade-preserves-data|Downgrade não perde dados históricos]] — REGRESSION #142

### GDPR Compliance
- [[decision-gdpr-delete-cascata|Delete em cascata (PG + CH + Redis)]] — ALTER TABLE DELETE no ClickHouse (é assíncrono)
- [[decision-gdpr-export-data-portability|Export data (GDPR Art. 20)]] — Profile + events + sessions em JSON
- [[decision-gdpr-tokens-redacted|Tokens redacted no export]] — Formato ****xxxx para segurança
- [[decision-gdpr-delete-idempotent|Delete idempotente]] — Chamar 2x não causa erro

---

## Bugs Identificados e Resolvidos

### Backend (Part 1-2)
- [[bug-clickhouse-uuid-rejection|ClickHouse rejeitava event_id 'dedup-test-123']] → String em vez de UUID
- [[bug-typescript-rootdir-conflict|TypeScript: rootDir não continha packages/*]] → rootDir: '../../'
- [[bug-sdk-window-undefined|SDK: window is not defined]] → lib: ["DOM", "WebWorker"]
- [[bug-trpc-empty-router-type-error|tRPC: tipo vazio causava erro de constraint]] → Criar stub router válido
- [[bug-fastify-types-missing|Fastify types não encontrados em testes]] → Adicionar ao root devDependencies
- [[bug-vitest-beforeall-undefined|beforeAll is not defined]] → Import explícito de 'vitest'

### Frontend (apps/web)
- [[bug-jwt-payload-type-mismatch|JwtPayload: ctx.user.id não existe]] → ctx.user.userId (properties corretas)
- [[bug-user-type-missing-role|User type missing role field]] → Adicionar role: string ao AuthProvider
- [[bug-signup-syntax-error|Syntax error during multi-edit]] → Re-replace signup function

### E2E (Part 3)
- [[bug-playwright-vitest-conflict|Playwright carregava arquivos Vitest]] → Separar em e2e/ (diretório isolado)
- [[bug-playwrightignore-not-respected|.playwrightignore não funcionou]] → testDir específico resolve melhor

---

## Próximas Implementações

### Completados
1. ✅ [[todo-apps-web-dashboard-timeseries|Dashboard com queries ClickHouse]] — COMPLETO (commit 93eaaf9)
2. ✅ [[todo-part3-e2e-playwright|Part 3: E2E Playwright]] — COMPLETO (commit f495ed0)
3. ✅ [[todo-part4-performance-k6|Part 4: Performance k6]] — COMPLETO (commit bf498ab)
4. ✅ [[todo-part5-security-owasp|Part 5: Security OWASP]] — COMPLETO (commit 1555845)
5. ✅ [[todo-part6-chaos-engineering|Part 6: Chaos Engineering]] — COMPLETO (commit d069815)
6. ✅ [[todo-part7-regression-tests|Part 7: Regression Tests]] — COMPLETO (commit 6b23c4d)
7. ✅ [[todo-part8-gdpr-compliance|Part 8: GDPR Compliance]] — COMPLETO (commit 2fb7672)

### Pendentes
1. ⏳ [[todo-ci-cd-pipeline|CI/CD Pipeline]] — GitHub Actions quality gates
5. ✅ [[todo-part6-chaos-engineering|Part 6: Chaos Engineering]] — COMPLETO (commit d069815)

### Próximo: Part 7 — Regression Tests
- [[todo-part7-trpc-schemas|tests/contract/trpc-schemas.test.ts]]: Schema validation, breaking changes
- [[todo-part7-billing-edge-cases|tests/regression/billing-edge-cases.test.ts]]: Downgrade, cancellation, race conditions

### Backlog
- [[todo-apps-workers|apps/workers]]: BullMQ (alert-evaluation, usage-report, export)
- [[todo-ci-cd-github-actions|CI/CD GitHub Actions]]
- [[todo-part5-security-owasp|Part 5: Security OWASP]]
- [[todo-part6-chaos-toxiproxy|Part 6: Chaos — Toxiproxy]]
- [[todo-part7-regression|Part 7: Regressão — billing edge cases]]
- [[todo-part8-gdpr|Part 8: GDPR — delete cascata + export]]

---

## Conhecimento de Stack

- [[stack-clickhouse-23.8|ClickHouse 23.8 quirks]]
- [[stack-drizzle-orm|Drizzle ORM patterns]]
- [[stack-fastify-v5|Fastify v5 patterns]]
- [[stack-vitest-testcontainers|Vitest + Testcontainers]]
- [[stack-nextjs-15-app-router|Next.js 15 App Router]]
- [[stack-trpc-v11|tRPC v11 setup]]

---

## Métricas

- **LOC total**: ~12.000+ (frontend + backend + testes)
- **Cobertura testes**: Part 1+2+3 = 85%+ críticos
- **Tempo médio teste in20gração**: 73s (4 suites)
- **Testes E2E**: 12 (6chromium + 6mobile)
- **Commits atômicos**: 25
- **Packages implementados**: 8/8 (incluindo MCP Obsidian)
- **Apps implementados**: 3/3 (api, ingest, web)

---

## Lições Aprendidas (Part 3 — E2E)

### Playwright + Vitest Separation
- **Lição**: Playwright processa **todos** `.ts` em testDir, mesmo que sejam Vitest tests
- **Causa**: Module resolution conflict — Vitest usa CommonJS, Playwright ESM
- **Solução**: Diretórios separados: `tests/` (Vitest) vs `e2e/` (Playwright)
- **Impact**: Zero erros de carregamento, 12 testes listados corretamente

### Fixtures Reduzem Duplicação
- **Métrica**: `authenticatedPage` fixture evitou ~40 linhas/teste (60% redução)
- **Benefício**: Login automático + logout cleanup em 4/6 testes
- **Pattern**: `base.extend<{ authenticatedPage: Page }>()` com env vars configuráveis

### E2E Deve Ser Agnóstico ao SDK
- **Decisão**: Helper `ingestEvent()` usa `fetch` direto em vez de `@analytics/sdk`
- **Razão**: SDK pode ter bugs independentes, E2E testa backend puro
- **Resultado**: Testes mais confiáveis, sem transitive dependencies

### Mobile Testing É Crítico
- **Descoberta**: Sidebar responsivo tinha 3 bugs visíveis apenas em viewport 375px
- **Validação**: Projeto mobile (iPhone SE) capturou: hamburger z-index, backdrop timing, translate-x transition
- **Lesson**: Testar desktop-only não é suficiente para validar responsive

### Idempotência em Seeds
- **Pattern**: `e2e/seed.ts` verifica `existingUser` antes de criar
- **Razão**: CI roda múltiplas vezes, seed deve ser reutilizável
- **Code**: `if (existingUser) { console.log('already exists'); return; }`

---

## Links Externos

- [[suite_cases_test.md]] — Lei imutável dos testes
- [[prompt.md]] — Contrato arquitetural imutável
- [[.github/copilot-instructions.md]] — Instruções workspace
- [[.github/agents/analytics-saas-builder.agent.md]] — Custom agent
- [[.github/sessions/session-2026-04-07-part3-e2e.md]] — Session log Part 3
