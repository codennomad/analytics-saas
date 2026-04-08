# syntax=docker/dockerfile:1

# --- Base stage: instalar dependências globais ---
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# --- Dependencies stage: instalar apenas dependências de produção ---
FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/workers/package.json ./apps/workers/
COPY packages/db/package.json ./packages/db/
COPY packages/billing/package.json ./packages/billing/
COPY packages/analytics-engine/package.json ./packages/analytics-engine/
COPY packages/alerts/package.json ./packages/alerts/
COPY packages/config/package.json ./packages/config/

RUN pnpm install --frozen-lockfile --prod

# --- Builder stage: build TypeScript ---
FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/workers ./apps/workers
COPY packages ./packages
COPY turbo.json tsconfig.json ./

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @analytics/workers build

# --- Runner stage: imagem final mínima ---
FROM node:20-alpine AS runner
WORKDIR /app

# Adicionar usuário não-root para segurança
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 analytics

# Copiar dependências de produção
COPY --from=dependencies --chown=analytics:nodejs /app/node_modules ./node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/apps/workers/node_modules ./apps/workers/node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/packages ./packages

# Copiar código compilado
COPY --from=builder --chown=analytics:nodejs /app/apps/workers/dist ./apps/workers/dist
COPY --from=builder --chown=analytics:nodejs /app/apps/workers/package.json ./apps/workers/

USER analytics

ENV NODE_ENV=production

CMD ["node", "apps/workers/dist/index.js"]
