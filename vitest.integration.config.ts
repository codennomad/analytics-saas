import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'],
    alias: {
      '@analytics/db': resolve(__dirname, 'packages/db/src/index.ts'),
      '@analytics/billing': resolve(__dirname, 'packages/billing/src/index.ts'),
      '@analytics/rbac': resolve(__dirname, 'packages/rbac/src/index.ts'),
      '@analytics/alerts': resolve(__dirname, 'packages/alerts/src/index.ts'),
      '@analytics/sdk': resolve(__dirname, 'packages/sdk/src/index.ts'),
      '@analytics/analytics-engine': resolve(__dirname, 'packages/analytics-engine/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['./tests/setup/containers.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Run integration tests sequentially to avoid container conflicts
    pool: 'forks',
    poolOptions: {
      forks: { singleFork: true },
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
