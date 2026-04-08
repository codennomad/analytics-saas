// vitest.compliance.config.ts
// Config para testes de compliance (GDPR, data retention, etc)
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    name: 'compliance',
    include: ['tests/compliance/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup/containers.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Sequencial para evitar conflitos de containers
    pool: 'forks',
    poolOptions: {
      forks: {
        singleFork: true,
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
