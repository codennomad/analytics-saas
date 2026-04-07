# Commit bbabd5a: apps/web Scaffold — Next.js 15

**Commit**: `bbabd5a` | **Data**: 2026-04-07 | **Autor**: analytics-saas-builder

## Resumo

Scaffold baseline do dashboard Next.js 15 com Tailwind, Radix UI e tRPC stub. Compila sem erros.

## Estrutura Criada

```
apps/web/
├── package.json           — Next 15.1.7, tRPC 11, Radix UI, Recharts
├── tsconfig.json          — lib: DOM, jsx: preserve, paths: @/*
├── next.config.ts         — reactStrictMode, typedRoutes
├── tailwind.config.ts     — Radix theme vars
├── postcss.config.mjs     — Tailwind + autoprefixer
├── src/
│   ├── app/
│   │   ├── layout.tsx     — TrpcProvider wrapper
│   │   ├── page.tsx       — Redirect to /dashboard
│   │   ├── globals.css    — Tailwind base + Radix theme
│   │   └── dashboard/
│   │       └── page.tsx   — Placeholder
│   └── lib/
│       ├── trpc/
│       │   └── client.tsx — tRPC stub (TempAppRouter)
│       └── utils.ts       — cn() helper
├── .env.example           — Variáveis de ambiente
└── .gitignore             — .next/, node_modules/
```

## Decisões Técnicas

### tRPC Stub Router

Problema: `import { AppRouter } from '@analytics/api'` não existe ainda.

**Solução**: Criar router temporário válido:
```typescript
import { initTRPC } from '@trpc/server';
const t = initTRPC.create();
const tempRouter = t.router({});
type TempAppRouter = typeof tempRouter;

export const trpc = createTRPCReact<TempAppRouter>();
```

**Razão**: Permite build do Next.js sem bloquear em dependência externa.

**Próximo passo**: Substituir por `import { AppRouter } from '@analytics/api'` quando criar tRPC router real.

### Versões Ajustadas

Erro inicial com versões `next`:
```
@trpc/client: "next" → "^11.0.0"
@trpc/react-query: "next" → "^11.0.0"
@trpc/server: "next" → "^11.0.0"
```

Erro com versões não publicadas:
```
@t3-oss/env-nextjs: "^0.12.3" → "^0.13.11"
lucide-react: "^0.469.1" → "^1.7.0"
```

## Build Validado

```bash
cd apps/web
npx next build
# ✓ Compiled successfully
# Route: / → redirect → /dashboard
```

## Arquivos Críticos

- `apps/web/src/lib/trpc/client.tsx:10` — tRPC stub
- `apps/web/tailwind.config.ts` — Radix theme completo
- `apps/web/src/app/layout.tsx` — TrpcProvider + Inter font

## Trade-off

**Pro**: Desbloqueia desenvolvimento frontend independente do backend.  
**Contra**: Tipo `TempAppRouter` não tem procedures reais (será substituído).

## Próximos Passos

1. Criar `apps/api/src/trpc/router.ts` → AppRouter real
2. Implementar auth pages (/login, /signup)
3. Implementar dashboard com queries ClickHouse

## Dependências Instaladas

```
next: 15.1.7
react: 19.0.0
@trpc/client: 11.0.0
@tanstack/react-query: 5.68.2
@radix-ui/react-*: v1/v2
tailwindcss: 3.4.19
recharts: 2.15.3
```

## Links

- [[arch-apps-web]]
- [[todo-apps-web-auth-pages]]
- [[MOC-analytics-saas#Commits Validados]]
