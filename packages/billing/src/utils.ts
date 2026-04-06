/**
 * Returns the current month in YYYY-MM format (UTC).
 */
export function getCurrentMonth(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Builds the Redis key for an org's monthly usage counter.
 */
export function usageKey(orgId: string, month?: string): string {
  return `usage:${orgId}:${month ?? getCurrentMonth()}`;
}
