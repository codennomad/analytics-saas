# analytics-saas — Instruções do Workspace

Plataforma SaaS de analytics em tempo real, multi-tenant, production-grade.
Niveau Staff/Principal Engineer. Toda decisão é validada contra `suite_cases_test.md` — IMUTÁVEL.

---

## Regra Fundamental

```
Definir → Implementar → Validar (testes) → Avançar
```

Nunca pular etapas. Nenhum código sem teste passando. Nenhum commit sem suite verde.

---

## Stack Real (implementada — não alterar sem consenso)

| Camada | Tecnologia |
|--------|-----------|
| Monorepo | Turborepo + pnpm workspaces |
| TypeScript | 5.7.2, `moduleResolution: Bundler`, strict mode |
| HTTP (API) | Fastify v5 |
| HTTP (Ingest) | Fastify v5 (Node.js, não CF Workers) |
| ORM | Drizzle ORM + PostgreSQL 16 |
| OLAP | ClickHouse 23.8 (HTTP API) |
| Cache/Dedup | Redis 7 (ioredis) |
| Testes | Vitest + Testcontainers |
| Billing | Stripe (webhooks com idempotência) |
| Containers | Docker/docker-compose (dev) |

---

## Regras TypeScript — OBRIGATÓRIAS

- **ZERO extensões `.js`** em imports internos: `import { X } from './service'` ✓
- `moduleResolution: Bundler` — nunca `Node16`/`NodeNext` neste projeto
- `satisfies` preferido a `as` para type-safety sem widening
- Sem `any` implícito — ative `"noImplicitAny": true`
- Parâmetros opcionais de função com `?` ou valor default explícito

---

## ClickHouse — Regras Críticas

```
NUNCA usar UUID como tipo de event_id — usar String
NUNCA usar ISO 8601 ('T'/'Z') em timestamps — usar 'YYYY-MM-DD HH:MM:SS.mmm'
SEMPRE enviar DDL/INSERT via HTTP POST (não GET)
SEMPRE usar WITH FILL para garantir séries sem gaps
```

- `event_id` é `String`, não `UUID` (UUID rejeita valores não-UUID como `'dedup-test-123'`)
- DateTime64(3, 'UTC') → serializa como `'YYYY-MM-DD HH:MM:SS.mmm'`
- JSONEachRow: `DateTime` é retornado como `'YYYY-MM-DD HH:MM:SS'` → converter com `.replace(' ', 'T') + 'Z'`
- `LowCardinality(Enum8)` **não suportado** em 23.8 → usar `LowCardinality(String)`
- TTL: `toDateTime(event_at) + INTERVAL` (não DateTime64 direto)
- MVs: `events_hourly_mv` (coluna `hour`) e `events_daily_mv` (coluna `day`)
- WITH FILL TO é **exclusivo**: FROM X TO X+24h STEP 1h = 24 buckets

---

## Estrutura do Monorepo

```
apps/
  api/        Fastify v5 — auth, orgs, webhooks    ✅ completo
  ingest/     Fastify v5 — ingestão de eventos     ✅ completo
  web/        Next.js 14 App Router — dashboard    ❌ pendente
  workers/    BullMQ — jobs assíncronos             ❌ pendente
packages/
  db/               Drizzle schema + PG migrations  ✅
  billing/          Stripe + quota + metering       ✅
  rbac/             Permissões granulares           ✅
  alerts/           Avaliação de condições          ✅
  sdk/              SDK TypeScript embeddable       ✅
  analytics-engine/ ClickHouse OLAP engine          ✅
  config/           tsconfig, eslint base           ✅
tests/
  setup/        Testcontainers (PG + Redis + CH)    ✅
  helpers/      db, ingest, analytics               ✅
  integration/  2.1 auth, 2.2 ingest, 2.3 analytics, 2.4 billing  ✅ 21/21
  e2e/          Playwright                          ❌ pendente
```

---

## Configuração de Testes

```typescript
// vitest.integration.config.ts — NÃO ALTERAR ESTRUTURA
pool: 'forks', poolOptions: { forks: { singleFork: true } }  // Sequencial — evita conflito de containers
setupFiles: ['./tests/setup/containers.ts']                   // Testcontainers globais
testTimeout: 60_000 / hookTimeout: 120_000
```

- Deps de teste devem estar em `devDependencies` do **root** `package.json`
- Aliases de workspace em `vitest.integration.config.ts` (nunca em tsconfig para testes)
- `tests/setup/containers.ts` seta `process.env.DATABASE_URL`, `REDIS_URL`, `CLICKHOUSE_URL`

---

## Segurança — OWASP Top 10 obrigatório

- Argon2id para hashing de senhas (não bcrypt em código novo)
- JWT: access token 15min + refresh token 7 dias (rotação)
- Anti-timing attack: `timingSafeEqual` para comparações de segredo
- Stripe: verificar HMAC antes de processar qualquer webhook
- Multi-tenancy: toda query PG deve ter `organization_id` no WHERE
- Redis dedup key: `dedup:{orgId}:{eventId}` EX 86400
- Usage key Redis: `usage:{orgId}:{YYYY-MM}`
- Rate limiting no Fastify para endpoints de auth

---

## Convenções de Código

```typescript
// ✅ Correto
import { createDbClient } from '@analytics/db';
import { AnalyticsEngine } from '../engine';

// ❌ Errado
import { createDbClient } from '@analytics/db/index.js';
import { AnalyticsEngine } from '../engine.js';
```

- `buildApp()` / `buildIngestApp()` aceitam `{ testing, db, redis, clickhouse }` para injeção de dependência
- Funções `toChDateTime(date: Date): string` devem incluir milissegundos: `.mmm`
- Fire-and-forget: `redis.incrby(...).catch(() => {})` — nunca bloqueiam a resposta
- `satisfies Omit<T, 'optional_field'>` ao construir objetos parciais

---

## Git — Convenções de Commit

```
feat: Part X complete - descrição curta
fix: descrição do bug e solução
test: descrição dos testes adicionados/corrigidos
```

Commits são **atômicos** por milestone (Part 1, 2A, 2B, 2 complete...).

### Status atual de commits

| Hash | Conteúdo |
|------|---------|
| `da136cd` | Part 1: monorepo + 25/25 unit tests |
| `f03b2c1` | Part 2A: apps/api + auth 8/8 |
| `d8260f2` | Part 2B: apps/ingest + ingest 6/6 |
| `004d8e8` | Part 2 complete: analytics+billing 21/21 |

---

## suite_cases_test.md — LEI IMUTÁVEL

Este arquivo define exatamente o comportamento esperado. **NUNCA modificar.**
Toda implementação deve satisfazer os testes descritos nele.
Se um teste parece impossível, investigar a implementação — nunca alterar o spec.

Partes restantes para implementar:
- **Parte 3**: E2E com Playwright (login, dashboard, analytics)
- **Parte 4**: Performance (k6, SLOs)
- **Parte 5**: Segurança (OWASP, auth bypass)
- **Parte 6**: Caos (Toxiproxy, resiliência)

---

## Regras de Banco de Dados (Sankhya — SEPARADO deste projeto)

Ver memória do usuário em `/memories/sankhya-regras-seguranca.md`.
NUNCA misturar conexões Sankhya com este projeto.
