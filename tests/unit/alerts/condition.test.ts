import { describe, it, expect } from 'vitest';
import { evaluateCondition } from '@analytics/alerts';
import type { AlertOperator } from '@analytics/db';

describe('evaluateCondition', () => {
  const matrix: Array<[number, string, number, boolean]> = [
    [150, 'gt',  100, true],  [100, 'gt',  100, false],
    [50,  'lt',  100, true],  [100, 'lt',  100, false],
    [100, 'eq',  100, true],  [99,  'eq',  100, false],
    [105, 'gte', 100, true],  [100, 'gte', 100, true],
    [95,  'lte', 100, true],  [101, 'lte', 100, false],
  ];

  it.each(matrix)('val=%d op=%s thr=%d → %s', (v, op, t, expected) => {
    expect(evaluateCondition(v, op as AlertOperator, t)).toBe(expected);
  });

  it('lança erro para operador desconhecido', () => {
    expect(() => evaluateCondition(1, 'unknown' as AlertOperator, 1)).toThrow('Unknown operator');
  });
});
