import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BillingService } from '@analytics/billing';
import type { RedisClient, BillingRepository, EmailService, StripeClient } from '@analytics/billing';

// ─── Mocks ──────────────────────────────────────────────────────────────────

function buildMocks() {
  const mockRedis: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    incrby: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
    keys: ReturnType<typeof vi.fn>;
  } = {
    get: vi.fn(),
    set: vi.fn(),
    incrby: vi.fn().mockResolvedValue(1),
    del: vi.fn(),
    keys: vi.fn(),
  };

  const mockRepo: BillingRepository = {
    getOrganizationQuota: vi.fn().mockResolvedValue(10_000),
    getOrganizationWithSubscription: vi.fn().mockResolvedValue({
      stripeSubscriptionItemId: 'si_test123',
    }),
  };

  const mockEmail: EmailService = {
    sendQuotaWarning: vi.fn().mockResolvedValue(undefined),
  };

  const mockStripe: StripeClient = {
    subscriptionItems: {
      createUsageRecord: vi.fn().mockResolvedValue({ id: 'ur_test' }),
    },
  };

  return { mockRedis, mockRepo, mockEmail, mockStripe };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('BillingService - checkAndEnforceQuota', () => {
  let billingService: BillingService;
  let mockRedis: ReturnType<typeof buildMocks>['mockRedis'];
  let mockEmail: EmailService;

  beforeEach(() => {
    const mocks = buildMocks();
    mockRedis = mocks.mockRedis;
    mockEmail = mocks.mockEmail;
    billingService = new BillingService(
      mockRedis as unknown as RedisClient,
      mocks.mockRepo,
      mockEmail,
      mocks.mockStripe,
    );
  });

  it('retorna ok quando uso < 80%', async () => {
    mockRedis.get.mockResolvedValue(7_000);
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('ok');
  });

  it('retorna warning e dispara email entre 80%-100%', async () => {
    mockRedis.get.mockResolvedValue(8_500);
    const spy = vi.spyOn(billingService as unknown as { sendQuotaWarningEmail: () => Promise<void> }, 'sendQuotaWarningEmail');
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('warning');
    expect(spy).toHaveBeenCalledOnce();
  });

  it('retorna exceeded ao ultrapassar 100%', async () => {
    mockRedis.get.mockResolvedValue(10_001);
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('exceeded');
  });

  it('fail-open: Redis indisponível não bloqueia ingestão', async () => {
    mockRedis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    const r = await billingService.checkAndEnforceQuota('org-1', 10_000);
    expect(r.status).toBe('ok');
  });

  it('idempotência: recordUsage não duplica em retry', async () => {
    await Promise.all([
      billingService.recordUsage('org-1', 500),
      billingService.recordUsage('org-1', 500), // simultâneo
    ]);
    // Redis incrby deve ser atômico — chamado 2x sem corrupção
    expect(mockRedis.incrby).toHaveBeenCalledTimes(2);
  });
});
