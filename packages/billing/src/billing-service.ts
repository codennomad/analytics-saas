import type {
  QuotaStatus,
  RedisClient,
  BillingRepository,
  EmailService,
  StripeClient,
} from './types';
import { usageKey } from './utils';

export class BillingService {
  constructor(
    private readonly redis: RedisClient,
    private readonly repo: BillingRepository,
    private readonly emailService: EmailService,
    private readonly stripe: StripeClient,
  ) {}

  /**
   * Checks current usage against quota.
   * CRITICAL: Fail-open — Redis errors must not block event ingestion.
   */
  async checkAndEnforceQuota(orgId: string, quota: number): Promise<QuotaStatus> {
    let current = 0;

    try {
      const raw = await this.redis.get<number>(usageKey(orgId));
      current = raw ?? 0;
    } catch {
      // Fail-open: Redis unavailable does not block ingestion
      return { status: 'ok', current: 0, quota, percentage: 0 };
    }

    const percentage = quota > 0 ? (current / quota) * 100 : 0;

    if (percentage >= 100) {
      return { status: 'exceeded', current, quota, percentage };
    }

    if (percentage >= 80) {
      // Fire-and-forget — quota warning email; errors must not surface
      void this.sendQuotaWarningEmail(orgId, percentage);
      return { status: 'warning', current, quota, percentage };
    }

    return { status: 'ok', current, quota, percentage };
  }

  /**
   * Records event usage both in Redis (dashboard) and Stripe (billing).
   * Redis incrby is atomic — concurrent calls never corrupt the counter.
   */
  async recordUsage(orgId: string, eventCount: number): Promise<void> {
    const org = await this.repo.getOrganizationWithSubscription(orgId);

    // Always update the local Redis counter
    await this.redis.incrby(usageKey(orgId), eventCount);

    if (org.stripeSubscriptionItemId) {
      await this.stripe.subscriptionItems.createUsageRecord(org.stripeSubscriptionItemId, {
        quantity: eventCount,
        action: 'increment',
        timestamp: Math.floor(Date.now() / 1000),
      });
    }
  }

  private async sendQuotaWarningEmail(orgId: string, percentage: number): Promise<void> {
    await this.emailService.sendQuotaWarning(orgId, percentage);
  }
}
