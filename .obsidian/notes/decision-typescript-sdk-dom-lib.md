# SDK: Necessita lib DOM para APIs de navegador

**Status**: [RESOLVIDO] | **Commit**: `a882a84` | **Data**: 2026-04-07

## Contexto

Erros TypeScript em `packages/sdk/src/analytics.ts`:
```
Não é possível encontrar o nome 'window'.
Não é possível encontrar o nome 'document'.
A propriedade 'sendBeacon' não existe no tipo 'Navigator'.
```

## Causa Raiz

SDK usa APIs de navegador (`window`, `document.referrer`, `navigator.sendBeacon`), mas `tsconfig` herdado de `base.json` tinha apenas `lib: ["ES2022"]`.

## Decisão

Criar `packages/sdk/tsconfig.json` com `lib: ["ES2020", "DOM", "WebWorker"]`.

```json
{
  "extends": "../../packages/config/tsconfig/base.json",
  "compilerOptions": {
    "outDir": "dist",
    "lib": ["ES2020", "DOM", "WebWorker"],  // ← Solução
    "noUnusedLocals": false
  }
}
```

**Razão**: SDK é embeddable — roda tanto em browser (DOM) quanto em Node.js (sem DOM, mas isomórfico).

## Observação

WebWorker incluído para suporte futuro a Service Workers.

## Implementação

Arquivo criado: `packages/sdk/tsconfig.json`

## Código Afetado

```typescript
// packages/sdk/src/analytics.ts:26
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => this.flushSync());
}

// packages/sdk/src/analytics.ts:63
const browserProps = typeof window !== 'undefined'
  ? { url: window.location.href, referrer: document.referrer }
  : {};

// packages/sdk/src/analytics.ts:118
navigator.sendBeacon(`${this.config.endpoint}/batch`, payload);
```

## Arquivos Afetados

- `packages/sdk/tsconfig.json` — CRIADO
- `packages/sdk/src/analytics.ts` — sem mudanças (código já correto, só faltava lib)

## Links

- [[arch-packages-sdk]]
- [[decision-typescript-rootdir-monorepo]]
