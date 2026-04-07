# Vitest: pool forks + singleFork para Testcontainers

**Status**: [VALIDADO] | **Commit**: `da136cd` | **Data**: Part 1

## Contexto

Testcontainers cria containers globais para PostgreSQL, Redis e ClickHouse. Execução paralela de testes causava conflitos.

## Decisão

```typescript
// vitest.integration.config.ts
export default defineConfig({
  test: {
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,  // ← Sequencial
      },
    },
  },
});
```

**Razão**: `singleFork: true` força execução sequencial das suites, evitando que múltiplos workers tentem iniciar containers simultâneos.

## Alternativa Rejeitada

`pool: 'threads'` — Testcontainers não funciona bem com worker threads (problema de lifecycle).

## Trade-off

**Pro**: Estabilidade 100%, sem race conditions.  
**Contra**: Testes levam ~73s (sequenciais) vs ~30s (paralelos estimado).  
**Mitigação**: Para CI, considerar matrix strategy (rodar suites em jobs paralelos).

## Observação Crítica

Container lifecycle em `tests/setup/containers.ts`:
```typescript
import { beforeAll, afterAll } from 'vitest';  // ← Import explícito obrigatório

beforeAll(async () => { /* start containers */ }, 120_000);
afterAll(async () => { /* stop containers */ });
```

Sem import explícito, `beforeAll is not defined` em runtime.

## Implementação

- `vitest.integration.config.ts:10` — pool config
- `tests/setup/containers.ts:9` — import de vitest
- `package.json:13` — `test:integration` script

## Performance Medida

- Total: 78.63s (transform 785ms, setup 2.13s, testes 73.93s)
- 4 suites, 21 testes
- Setup containers: ~2s por suite (8s total overhead)

## Links

- [[decision-test-deps-root]]
- [[bug-vitest-beforeall-undefined]]
