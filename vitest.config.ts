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
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      thresholds: {
        statements: 80,
        branches: 70,
        functions: 80,
        lines: 80,
      },
      include: [
        'packages/billing/src/**',
        'packages/rbac/src/**',
        'packages/alerts/src/**',
        'packages/sdk/src/**',
      ],
      exclude: [
        'node_modules/**',
        '**/*.config.ts',
        '**/migrations/**',
        '**/generated/**',
        '**/dist/**',
        '**/index.ts',
      ],
    },
    poolOptions: { threads: { maxThreads: 4 } },
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
