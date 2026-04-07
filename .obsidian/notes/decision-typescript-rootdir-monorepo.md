# TypeScript: rootDir em monorepo com cross-references

**Status**: [RESOLVIDO] | **Commit**: `a882a84` | **Data**: 2026-04-07

## Contexto

Erros TypeScript em `apps/api` e `apps/ingest`:
```
O arquivo 'packages/db/src/index.ts' não está em 'rootDir' 'apps/api'.
Espera-se que 'rootDir' contenha todos os arquivos de origem.
```

## Causa Raiz

TypeScript espera que `rootDir` contenha **todos** os arquivos compilados. Em monorepo onde `apps/*` importa `packages/*`, o rootDir padrão (`./src`) não inclui `../../packages`.

## Decisão

Definir `rootDir: "../../"` em `apps/*/tsconfig.json` para abranger todo o monorepo.

```json
// apps/api/tsconfig.json
{
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "../../",  // ← Solução
    "paths": {
      "@analytics/db": ["../../packages/db/src/index.ts"]
    }
  }
}
```

**Razão**: Permite imports cross-package sem conflito de estrutura de output.

## Alternativa Rejeitada

`composite: true` + `references` — Complexidade desnecessária para build simples.

## Implementação

- `apps/api/tsconfig.json` — `rootDir: "../../"`
- `apps/ingest/tsconfig.json` — `rootDir: "../../"`
- `packages/analytics-engine/tsconfig.json` — `rootDir: "./src"` (sem cross-refs)

## Trade-off

**Pro**: Resolve erro de compilação imediatamente.  
**Contra**: Output `dist/` replica estrutura completa do monorepo (apps/ + packages/).  
**Mitigação**: Build de produção usa bundler (não tsc direto), então estrutura de dist não importa.

## Arquivos Afetados

- `apps/api/tsconfig.json:5`
- `apps/ingest/tsconfig.json:5`
- `packages/analytics-engine/tsconfig.json:5`

## Links

- [[bug-typescript-rootdir-conflict]]
- [[decision-typescript-no-js-extension]]
