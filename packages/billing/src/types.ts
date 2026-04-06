export interface QuotaStatus {
  status: 'ok' | 'warning' | 'exceeded';
  current: number;
  quota: number;
  percentage: number;
}

export interface RedisClient {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: string | number, options?: { ex?: number }): Promise<void>;
  incrby(key: string, increment: number): Promise<number>;
  del(key: string): Promise<number>;
  keys(pattern: string): Promise<string[]>;
}

export interface BillingRepository {
  getOrganizationQuota(orgId: string): Promise<number>;
  getOrganizationWithSubscription(
    orgId: string,
  ): Promise<{ stripeSubscriptionItemId: string | null }>;
}

export interface EmailService {
  sendQuotaWarning(orgId: string, percentage: number): Promise<void>;
}

export interface StripeClient {
  subscriptionItems: {
    createUsageRecord(
      itemId: string,
      data: { quantity: number; action: 'increment'; timestamp: number },
    ): Promise<{ id: string }>;
  };
}
