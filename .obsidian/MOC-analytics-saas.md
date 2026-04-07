# analytics-saas — Map of Content (MOC)

**Status**: Em construção ativa | **Último commit**: `bd4d555` | **Data**: 2026-04-07

---

## Estado Atual do Projeto

### Commits Validados
- [[commit-da136cd-part1-unit-tests|da136cd]] — Part 1: 25/25 unit tests
- [[commit-f03b2c1-part2a-auth|f03b2c1]] — Part 2A: apps/api + auth 8/8
- [[commit-d8260f2-part2b-ingest|d8260f2]] — Part 2B: apps/ingest + ingest 6/6
- [[commit-004d8e8-part2-complete|004d8e8]] — Part 2 complete: analytics+billing 21/21
- [[commit-a4323af-github-agent|a4323af]] — .github agent + copilot-instructions
- [[commit-6cf1e08-agent-obsidian-protocol|6cf1e08]] — Agent completo com Obsidian protocol
- [[commit-a882a84-typescript-fixes|a882a84]] — TypeScript config fixes
- [[commit-bbabd5a-web-scaffold|bbabd5a]] — apps/web scaffold Next.js 15
- [[commit-bd4d555-custom-mcp-server|bd4d555]] — MCP server customizado para Obsidian

### Testes
- **Unit**: 25/25 ✅
- **Integration**: 21/21 ✅ (auth 8, ingest 6, analytics 4, billing 3)
- **E2E**: 0/? ❌ (bloqueado — requer apps/web completo)
- **Performance**: 0/? ❌
- **Security**: 0/? ❌
- **Chaos**: 0/? ❌

### Arquitetura Implementada
- [[arch-monorepo-structure|Monorepo]]: Turborepo + pnpm workspaces
- [[arch-typescript-config|TypeScript]]: 5.9.3, moduleResolution Bundler, rootDir customizado
- [[arch-apps-api|apps/api]]: Fastify v5 — auth, webhooks, organizations
- [[arch-apps-ingest|apps/ingest]]: Fastify v5 — quota, dedup, geo, ClickHouse
- [[arch-apps-web|apps/web]]: Next.js 15 — scaffold, tRPC stub
- [[arch-packages-db|packages/db]]: Drizzle ORM + PostgreSQL 16
- [[arch-packages-analytics-engine|packages/analytics-engine]]: ClickHouse HTTP client
- [[arch-packages-billing|packages/billing]]: Stripe + quota + metering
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

### Arquitetura Real vs Spec
- [[divergence-ingest-fastify-not-cf-workers|apps/ingest: Fastify Node.js, não CF Workers]] — Decisão de implementação inicial

### Testcontainers
- [[decision-vitest-single-fork|pool: forks, singleFork: true]] — Evita conflito de containers simultâneos
- [[decision-test-deps-root|Deps de teste em root devDependencies]] — Vitest, fastify, testcontainers
- [[decision-setup-containers-import-vitest|beforeAll/afterAll importados de vitest]] — Resolver erro de runtime

### Infraestrutura
- [[decision-custom-mcp-server|MCP server customizado em vez de Docker MCP]] — Integração direta stdio com VS Code

---

## Bugs Identificados e Resolvidos

- [[bug-clickhouse-uuid-rejection|ClickHouse rejeitava event_id 'dedup-test-123']] → String em vez de UUID
- [[bug-typescript-rootdir-conflict|TypeScript: rootDir não continha packages/*]] → rootDir: '../../'
- [[bug-sdk-window-undefined|SDK: window is not defined]] → lib: ["DOM", "WebWorker"]
- [[bug-trpc-empty-router-type-error|tRPC: tipo vazio causava erro de constraint]] → Criar stub router válido
- [[bug-fastify-types-missing|Fastify types não encontrados em testes]] → Adicionar ao root devDependencies
- [[bug-vitest-beforeall-undefined|beforeAll is not defined]] → Import explícito de 'vitest'

---

## Próximas Implementações

### Prioridade Imediata
1. [[todo-apps-web-auth-pages|Auth pages]]: /login, /signup com tRPC
2. [[todo-apps-api-trpc-router|tRPC router real]] no apps/api
3. [[todo-apps-web-dashboard-timeseries|Dashboard com queries ClickHouse]]
4. [[todo-part3-e2e-playwright|Part 3: E2E Playwright]]

### Backlog
- [[todo-apps-workers|apps/workers]]: BullMQ (alert-evaluation, usage-report, export)
- [[todo-ci-cd-github-actions|CI/CD GitHub Actions]]
- [[todo-part4-performance-k6|Part 4: Performance k6]]
- [[todo-part5-security-owasp|Part 5: Security OWASP]]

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

- **LOC total**: ~4500 (estimado)
- **Cobertura testes**: Part 1 + 2 = 80%+ críticos
- **Tempo médio teste integração**: 73s (4 suites)
- **Commits atômicos**: 8
- **Packages implementados**: 7/7 base

---

## Links Externos

- [[suite_cases_test.md]] — Lei imutável dos testes
- [[prompt.md]] — Contrato arquitetural imutável
- [[.github/copilot-instructions.md]] — Instruções workspace
- [[.github/agents/analytics-saas-builder.agent.md]] — Custom agent
