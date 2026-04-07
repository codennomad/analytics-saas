import { test as base, expect, Page } from '@playwright/test';
import type { FastifyInstance } from 'fastify';

/**
 * Fixture para página autenticada — evita repetir login em cada teste
 * Usa credenciais do ambiente (E2E_USER_EMAIL, E2E_USER_PASSWORD)
 */
export const test = base.extend<{ authenticatedPage: Page }>({
  authenticatedPage: async ({ page }, use) => {
    const email = process.env.E2E_USER_EMAIL || 'e2e@test.com';
    const password = process.env.E2E_USER_PASSWORD || 'SecurePass123!@#';

    // Fazer login
    await page.goto('/login');
    await page.fill('[name=email]', email);
    await page.fill('[name=password]', password);
    await page.click('[type=submit]');
    
    // Aguardar redirecionamento para dashboard
    await page.waitForURL('/dashboard', { timeout: 10_000 });

    // Disponibilizar página autenticada para o teste
    await use(page);

    //Cleanup: fazer logout após teste
    await page.goto('/settings/profile');
    await page.click('text=Logout');
  },
});

export { expect };

/**
 * Helper: simular ingestão de evento via API diretamente
 * (evita depender de SDK externo nos testes E2E)
 */
export async function ingestEvent(apiKey: string, event: {
  type: string;
  properties: Record<string, any>;
  eventId?: string;
  timestamp?: string;
}) {
  const response = await fetch('http://localhost:4000/batch', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify({
      batch: [{
        type: event.type,
        properties: event.properties,
        event_id: event.eventId || crypto.randomUUID(),
        timestamp: event.timestamp || new Date().toISOString(),
      }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Event ingestion failed: ${response.status} ${await response.text()}`);
  }

  return response.json();
}
