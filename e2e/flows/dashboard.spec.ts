import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../setup';

/**
 * Part 3.2 — Dashboard Analytics
 * 
 * Valida funcionalidades principais do dashboard:
 * - Filtros de período (date range)
 * - Exportação de dados (CSV)
 * - Criação e visualização de alertas
 */

test.describe('Dashboard Analytics', () => {
  test('filtros de data funcionam corretamente', async ({ authenticatedPage: page }) => {
    await page.goto('/dashboard');
    
    // Aguardar carregamento
    await expect(page.locator('h1')).toContainText(/Dashboard|Analytics/i, { timeout: 5_000 });

    // Clicar date picker
    const datePickerButton = page.locator('[data-testid=date-picker]').or(
      page.locator('button:has-text("Last 7 days")')
    ).first();
    
    await datePickerButton.click();
    
    // Selecionar "Last 7 days"
    const sevenDaysOption = page.locator('text=Last 7 days');
    await sevenDaysOption.click();

    // Aguardar tRPC request
    const responsePromise = page.waitForResponse(
      response => response.url().includes('/api/trpc/analytics.timeseries') && response.status() === 200,
      { timeout: 10_000 }
    );
    
    await responsePromise;

    // Verificar gráfico renderizado
    const chartContainer = page.locator('[data-testid=chart-container]').or(
      page.locator('svg').first()
    );
    
    await expect(chartContainer).toBeVisible({ timeout: 5_000 });
    
    // Skeleton não mais visível
    const skeleton = page.locator('[data-testid=loading-skeleton]');
    if (await skeleton.isVisible()) {
      await expect(skeleton).not.toBeVisible({ timeout: 5_000 });
    }
  });

  test('exportação de dados gera CSV válido', async ({ authenticatedPage: page }) => {
    await page.goto('/dashboard');
    await page.waitForLoadState('networkidle');

    // Botão export
    const exportButton = page.locator('[data-testid=export-csv-btn]').or(
      page.locator('button:has-text("Export")')
    ).first();

    // Aguardar download
    const downloadPromise = page.waitForEvent('download', { timeout: 15_000 });
    await exportButton.click();
    
    const download = await downloadPromise;
    const downloadPath = await download.path();
    
    if (!downloadPath) {
      throw new Error('Download failed - no file path');
    }

    // Validar CSV
    const content = fs.readFileSync(downloadPath, 'utf8');
    const lines = content.trim().split('\n');

    expect(lines.length).toBeGreaterThan(0);
    
    // Header
    const header = lines[0];
    expect(header).toMatch(/date.*pageviews.*unique.*visitors/i);
    
    // Dados
    expect(lines.length).toBeGreaterThan(1);
    
    if (lines.length > 1) {
      const firstDataLine = lines[1];
      const columns = firstDataLine.split(',');
      expect(columns.length).toBeGreaterThanOrEqual(2);
      expect(columns[0]).toMatch(/\d{4}-\d{2}-\d{2}/);
    }
  });

  test('alert configurado aparece na lista', async ({ authenticatedPage: page }) => {
    await page.goto('/alerts/new');
    
    const alertName = `High Traffic Alert ${Date.now()}`;
    
    await page.fill('[name=alertName]', alertName);
    
    const metricSelect = page.locator('[name=metric]');
    await metricSelect.selectOption('pageviews');
    
    const operatorSelect = page.locator('[name=operator]');
    await operatorSelect.selectOption('gt');
    
    await page.fill('[name=threshold]', '1000');
    
    const submitButton = page.locator('[type=submit]');
    await submitButton.click();
    
    await page.waitForURL('/alerts', { timeout: 10_000 });
    
    const alertLocator = page.locator(`text=${alertName}`);
    await expect(alertLocator).toBeVisible({ timeout: 5_000 });
    
    const alertRow = page.locator(`[data-testid="alert-row"]:has-text("${alertName}")`).or(
      page.locator(`tr:has-text("${alertName}")`)
    ).first();
    
    await expect(alertRow).toContainText('pageviews');
    await expect(alertRow).toContainText('1000');
  });

  test('navegação mobile com sidebar responsivo', async ({ page }) => {
    // Viewport mobile
    await page.setViewportSize({ width: 375, height: 667 });
    
    const email = process.env.E2E_USER_EMAIL || 'e2e@test.com';
    const password = process.env.E2E_USER_PASSWORD || 'SecurePass123!@#';
    
    await page.goto('/login');
    await page.fill('[name=email]', email);
    await page.fill('[name=password]', password);
    await page.click('[type=submit]');
    await page.waitForURL('/dashboard', { timeout: 10_000 });

    // Hamburger visível no mobile
    const hamburgerButton = page.locator('[data-testid=mobile-menu-button]').or(
      page.locator('button[aria-label*="menu"]')
    ).first();
    
    await expect(hamburgerButton).toBeVisible();

    // Abrir sidebar
    await hamburgerButton.click();
    await page.waitForTimeout(400);
    
    // Sidebar visível
    const sidebar = page.locator('[data-testid=sidebar]').or(
      page.locator('nav:has-text("Dashboard")')
    ).first();
    
    await expect(sidebar).toBeVisible();
    
    // Clicar backdrop para fechar
    const backdrop = page.locator('[data-testid=sidebar-backdrop]').or(
      page.locator('.bg-black\\/50')
    );
    
    if (await backdrop.isVisible()) {
      await backdrop.click();
      await page.waitForTimeout(400);
    }
    
    // Ou navegar para fechar automaticamente
    const projectsLink = sidebar.locator('text=Projects');
    await projectsLink.click();
    await page.waitForURL('/projects', { timeout: 5_000 });
  });
});
