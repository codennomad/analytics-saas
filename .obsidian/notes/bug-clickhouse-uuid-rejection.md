# ClickHouse: event_id deve ser String, não UUID

**Status**: [RESOLVIDO] | **Commit**: `d8260f2` | **Data**: 2026-04-07

## Contexto

Durante implementação da Part 2B (apps/ingest), os testes de idempotência falhavam com evento `event_id: 'dedup-test-123'`.

## Causa Raiz

ClickHouse tipo `UUID` valida formato RFC 4122 estritamente. Valores arbitrários como `'dedup-test-123'` são rejeitados com erro `Invalid UUID`.

## Observação

```sql
-- ❌ FALHA
event_id UUID DEFAULT generateUUIDv4()
-- INSERT INTO events (..., event_id) VALUES (..., 'dedup-test-123')
-- Erro: Invalid UUID

-- ✅ CORRETO
event_id String DEFAULT generateUUIDv4()
-- Aceita UUID válidos E strings arbitrárias
```

## Decisão

Usar `event_id String` em todos os schemas ClickHouse.

**Razão**: Testes precisam IDs customizados (`'dedup-test-123'`). String aceita UUID válidos sem perda de funcionalidade.

## Impacto

- Schema: `packages/db/src/migrations/clickhouse/001_events_schema.sql`
- Testes: `tests/integration/ingest/events.test.ts` — teste de dedup passa

## Arquivos Afetados

- `packages/db/src/migrations/clickhouse/001_events_schema.sql:6` — `event_id String`

## Lições

ClickHouse 23.8 valida tipos estritos. Para campos que podem receber valores arbitrários em testes, preferir `String` a tipos especializados.

## Links

- [[MOC-analytics-saas#Bugs Identificados]]
- [[stack-clickhouse-23.8]]
