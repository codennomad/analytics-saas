import type { AlertOperator } from '@analytics/db';

/**
 * Pure function — evaluates whether `value op threshold` is true.
 * This is the single source of truth for alert condition logic.
 *
 * @throws Error if the operator is unknown (explicit contract)
 */
export function evaluateCondition(
  value: number,
  operator: AlertOperator,
  threshold: number,
): boolean {
  switch (operator) {
    case 'gt':
      return value > threshold;
    case 'lt':
      return value < threshold;
    case 'eq':
      return value === threshold;
    case 'gte':
      return value >= threshold;
    case 'lte':
      return value <= threshold;
    default:
      throw new Error(`Unknown operator: ${String(operator)}`);
  }
}
