# syntax=docker/dockerfile:1

# --- Base stage: instalar dependências globais ---
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# --- Dependencies stage: instalar apenas dependências de produção ---
FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/db/package.json ./packages/db/
COPY packages/billing/package.json ./packages/billing/
COPY packages/rbac/package.json ./packages/rbac/
COPY packages/config/package.json ./packages/config/

RUN pnpm install --frozen-lockfile --prod

# --- Builder stage: build TypeScript ---
FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api ./apps/api
COPY packages ./packages
COPY turbo.json tsconfig.json ./

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @analytics/api build

# --- Runner stage: imagem final mínima ---
FROM node:20-alpine AS runner
WORKDIR /app

# Adicionar usuário não-root para segurança
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 analytics

# Copiar dependências de produção
COPY --from=dependencies --chown=analytics:nodejs /app/node_modules ./node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/packages ./packages

# Copiar código compilado
COPY --from=builder --chown=analytics:nodejs /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=analytics:nodejs /app/apps/api/package.json ./apps/api/

USER analytics
EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', (r) => r.statusCode === 200 ? process.exit(0) : process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
