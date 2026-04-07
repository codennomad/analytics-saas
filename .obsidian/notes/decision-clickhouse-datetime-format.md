# ClickHouse: DateTime formato 'YYYY-MM-DD HH:MM:SS.mmm'

**Status**: [VALIDADO] | **Commit**: `004d8e8` | **Data**: 2026-04-07

## Contexto

ClickHouse JSONEachRow **NÃO aceita ISO 8601** (`'2024-01-01T00:00:00Z'`).

## Observação

```javascript
// ❌ FALHA — ISO 8601 com T/Z
const isoDate = new Date().toISOString(); // '2024-01-01T00:00:00.000Z'
await clickhouse.insert({ event_at: isoDate }); // Erro de parsing

// ✅ CORRETO — Formato ClickHouse
function toChDateTime(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  const ms = String(date.getUTCMilliseconds()).padStart(3, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}.${ms}`;
}
```

## Decisão

Todo código que interage com ClickHouse DateTime64 deve usar `toChDateTime()`.

**Razão**: ClickHouse rejeita ISO 8601. Formato esperado é SQL-style com milissegundos.

## Implementação

- `apps/ingest/src/app.ts:46` — `toChDateTime()` helper
- `packages/analytics-engine/src/clickhouse.ts:10` — `toChDateTime()` exportado
- `packages/analytics-engine/src/clickhouse.ts:22` — `fromChDateTime()` para parsing de resposta

## Direção Oposta

JSONEachRow **retorna** DateTime como `'YYYY-MM-DD HH:MM:SS'` (sem milissegundos).
Converter para ISO: `.replace(' ', 'T') + 'Z'`

## Arquivos Afetados

- `apps/ingest/src/app.ts`
- `packages/analytics-engine/src/clickhouse.ts`

## Links

- [[decision-clickhouse-event-id-string]]
- [[stack-clickhouse-23.8]]
