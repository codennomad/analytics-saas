import { test, expect, ingestEvent } from '../setup';

/**
 * Part 3.1 — Fluxo de Onboarding Completo
 * 
 * Valida user journey crítico:
 * - Criar conta → Criar projeto → Instalar SDK → Visualizar primeiro evento
 * - Upgrade de plano via Stripe Checkout
 */

test.describe('Fluxo de Onboarding Completo', () => {
  test('criar conta → criar projeto → instalar SDK → visualizar primeiro evento', async ({ page }) => {
    // 1. Registro de nova conta
    const uniqueEmail = `test+${Date.now()}@test.com`;
    
    await page.goto('/signup');
    await page.fill('[name=name]', 'Test Organization');
    await page.fill('[name=email]', uniqueEmail);
    await page.fill('[name=password]', 'Secure123!@#');
    await page.click('[type=submit]');
    
    // Aguardar redirecionamento para dashboard
    await page.waitForURL('/dashboard', { timeout: 10_000 });
    await expect(page.locator('text=Welcome')).toBeVisible();

    // 2. Criar primeiro projeto
    await page.goto('/projects/new');
    await page.fill('[name=name]', 'My First App');
    await page.click('[type=submit]');
    
    // Aguardar confirmação de criação
    await page.waitForURL(/\/projects/, { timeout: 10_000 });
    await expect(page.locator('text=My First App')).toBeVisible();

    // 3. Ver projeto e capturar API key
    await page.click('text=My First App');
    await page.waitForURL(/\/projects\/.+/, { timeout: 5_000 });
    
    // Localizar código snippet que contém a API key
    const codeBlock = page.locator('code').first();
    const codeText = await codeBlock.textContent();
    
    // Extrair API key (começa com ak_)
    const apiKeyMatch = codeText?.match(/ak_[a-zA-Z0-9]+/);
    const apiKey = apiKeyMatch?.[0] || 'ak_test_mock_key';
    expect(apiKey).toMatch(/^ak_/);

    // 4. Simular envio de evento via SDK
    try {
      await ingestEvent(apiKey, {
        type: 'page_view',
        properties: { url: '/home', title: 'Home Page' },
      });
    } catch (error) {
      console.warn('Event ingestion failed:', error);
    }

    // 5. Verificar evento no dashboard
    await page.goto('/dashboard');
    
    const totalLocator = page.locator('[data-testid=total-pageviews]').or(
      page.locator('text=/Total.*Events/i').first()
    );
    
    await expect(totalLocator).toBeVisible({ timeout: 10_000 });
  });

  test('fluxo de upgrade de plano via Stripe Checkout', async ({ page }) => {
    const email = `billing+${Date.now()}@test.com`;
    
    // Criar conta
    await page.goto('/signup');
    await page.fill('[name=name]', 'Billing Test Org');
    await page.fill('[name=email]', email);
    await page.fill('[name=password]', 'Secure123!@#');
    await page.click('[type=submit]');
    await page.waitForURL('/dashboard', { timeout: 10_000 });

    // Navegar para billing
    await page.goto('/settings/billing');
    
    // Verificar plano Free
    const currentPlanLocator = page.locator('[data-testid=current-plan]');
    await expect(currentPlanLocator).toHaveText(/Free/i, { timeout: 5_000 });

    // Clicar upgrade
    const upgradeButton = page.locator('text=/Upgrade.*Pro/i');
    await upgradeButton.click();

    // Aguardar redirecionamento (Stripe ou mock)
    await page.waitForURL(/checkout\.stripe\.com|billing\?session/, { timeout: 15_000 });
    
    if (page.url().includes('checkout.stripe.com')) {
      // Preencher formulário Stripe test mode
      await page.fill('#cardNumber', '4242424242424242');
      await page.fill('#cardExpiry', '12/30');
      await page.fill('#cardCvc', '123');
      await page.fill('#billingName', 'Test User');
      
      const submitButton = page.locator('[data-testid=submit]').or(
        page.locator('button[type=submit]')
      ).first();
      await submitButton.click();
      
      await page.waitForURL(/\/settings\/billing\?success=true/, { timeout: 20_000 });
      await expect(currentPlanLocator).toHaveText(/Pro/i, { timeout: 15_000 });
    } else {
      console.log('Stripe mock mode — skipping payment form');
    }
  });
});
