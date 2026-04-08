// vitest.regression.config.ts
// Config para testes de regressão e contrato
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    name: 'regression',
    include: ['tests/contract/**/*.test.ts', 'tests/regression/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    globals: true,
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'threads',
    poolOptions: {
      threads: {
        singleThread: false,
      },
    },
  },
  resolve: {
    alias: {
      '@analytics/db': path.resolve(__dirname, './packages/db/src'),
      '@analytics/billing': path.resolve(__dirname, './packages/billing/src'),
      '@analytics/rbac': path.resolve(__dirname, './packages/rbac/src'),
      '@analytics/alerts': path.resolve(__dirname, './packages/alerts/src'),
      '@analytics/sdk': path.resolve(__dirname, './packages/sdk/src'),
      '@analytics/analytics-engine': path.resolve(__dirname, './packages/analytics-engine/src'),
      '@analytics/config': path.resolve(__dirname, './packages/config'),
    },
  },
});
