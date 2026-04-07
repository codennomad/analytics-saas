import { defineConfig, devices } from '@playwright/test';

/**
 * Configuração Playwright — analytics-saas E2E tests
 * Part 3 de suite_cases_test.md
 */
export default defineConfig({
  testDir: './e2e/flows', // Testes E2E em diretório separado
  fullyParallel: false, // Sequencial para evitar conflitos de dados
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1, // Um worker apenas — testes usam banco compartilhado
  reporter: [['html'], ['list']],
  timeout: 60_000,

  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'mobile',
      use: { ...devices['iPhone SE'] },
    },
  ],

  webServer: {
    command: 'pnpm --filter web dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
