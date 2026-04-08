# syntax=docker/dockerfile:1

# --- Base stage: instalar dependências globais ---
FROM node:20-alpine AS base
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# --- Dependencies stage: instalar apenas dependências de produção ---
FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ingest/package.json ./apps/ingest/
COPY packages/db/package.json ./packages/db/
COPY packages/billing/package.json ./packages/billing/
COPY packages/config/package.json ./packages/config/

RUN pnpm install --frozen-lockfile --prod

# --- Builder stage: build TypeScript ---
FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/ingest ./apps/ingest
COPY packages ./packages
COPY turbo.json tsconfig.json ./

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @analytics/ingest build

# --- Runner stage: imagem final mínima ---
FROM node:20-alpine AS runner
WORKDIR /app

# Adicionar usuário não-root para segurança
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 analytics

# Copiar dependências de produção
COPY --from=dependencies --chown=analytics:nodejs /app/node_modules ./node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/apps/ingest/node_modules ./apps/ingest/node_modules
COPY --from=dependencies --chown=analytics:nodejs /app/packages ./packages

# Copiar código compilado
COPY --from=builder --chown=analytics:nodejs /app/apps/ingest/dist ./apps/ingest/dist
COPY --from=builder --chown=analytics:nodejs /app/apps/ingest/package.json ./apps/ingest/

USER analytics
EXPOSE 3001

ENV NODE_ENV=production
ENV PORT=3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3001/health', (r) => r.statusCode === 200 ? process.exit(0) : process.exit(1))"

CMD ["node", "apps/ingest/dist/server.js"]
