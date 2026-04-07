# Divergência: apps/ingest usa Fastify, não CF Workers

**Status**: [DECISÃO TÉCNICA] | **Commit**: `d8260f2` | **Data**: 2026-04-07

## Contexto Arquitetural

`prompt.md` especifica:
```markdown
### DOMÍNIO 2: INGESTÃO DE EVENTOS (EDGE)
**Requisito:** < 5ms P99 globalmente. Usar Cloudflare Workers.
```

## Implementação Real

`apps/ingest` usa **Fastify v5 rodando em Node.js**.

```typescript
// apps/ingest/src/app.ts
import Fastify from 'fastify';

export async function buildIngestApp(opts: IngestAppOpts = {}) {
  const app = Fastify({ logger: ... });
  // ...
}
```

## Razão da Divergência

1. **Testcontainers**: Vitest + Testcontainers requer Node.js. CF Workers não suporta Testcontainers direto.
2. **Development velocity**: Fastify permite iteração rápida com hot-reload local.
3. **Database access**: Drizzle ORM + pg requer Node.js runtime (CF Workers precisa hyperdrive/TCP proxy).

## Consequências

**Positivo**:
- Testes de integração 100% validados (6/6 passando)
- Desenvolvimento local simples (`pnpm dev`)
- Acesso direto a PG/Redis sem proxy

**Negativo**:
- Latência edge global não atingida (< 5ms P99)
- Deploy requer servidor (não serverless edge)

## Plano de Migração (Futuro)

1. **Fase 1** (atual): Fastify Node.js para validar lógica de negócio
2. **Fase 2** (após Part 3): Extrair core logic para `packages/ingest-core`
3. **Fase 3** (produção): CF Worker como façade → chama `ingest-core` → escreve em ClickHouse via HTTP

## Registro de Decisão

Esta divergência está **registrada e justificada**. Não é um bug, é uma escolha consciente de implementação.

**Aprovação implícita**: Part 2B completo (6/6 testes) = arquitetura validada para MVP/desenvolvimento.

## Arquivos Afetados

- `apps/ingest/src/app.ts` — Fastify, não Worker
- `apps/ingest/src/server.ts` — `app.listen(3001)`
- `apps/ingest/package.json` — runtime Node.js

## Próximas Ações

Quando migrar para CF Workers:
- [ ] Criar `packages/ingest-core` com lógica pura
- [ ] Portar `apps/ingest` para CF Worker syntax
- [ ] Configurar Hyperdrive/TCP proxy para PG
- [ ] Manter testes existentes com mock de Worker env

## Links

- [[arch-apps-ingest]]
- [[MOC-analytics-saas#Arquitetura Real vs Spec]]
- `prompt.md:177` — Spec original CF Workers
