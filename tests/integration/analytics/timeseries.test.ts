import { describe, it, expect, beforeAll } from 'vitest';
import { getDb, getClickHouseUrl } from '../../setup/containers';
import { ClickHouseClient } from '../../../apps/ingest/src/services/clickhouse';
import { AnalyticsEngine } from '../../../packages/analytics-engine/src/index';
import { seedClickHouseEvents } from '../../helpers/analytics';
import { createTestProject } from '../../helpers/ingest';

/** Subtracts N days from a Date (UTC-safe). */
function subDays(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 24 * 60 * 60 * 1000);
}

let engine: AnalyticsEngine;
let TEST_ORG: string;
let TEST_PROJECT: string;

beforeAll(async () => {
  const chUrl = getClickHouseUrl();
  const ch = new ClickHouseClient(chUrl);
  engine = new AnalyticsEngine(chUrl);

  const { project, org } = await createTestProject(getDb());
  TEST_ORG = org.id;
  TEST_PROJECT = project.id;

  await seedClickHouseEvents(ch, {
    orgId: TEST_ORG,
    projectId: TEST_PROJECT,
    count: 10_000,
    dateRange: {
      from: subDays(new Date(), 30),
      to: new Date(),
    },
  });
}, 60_000);

describe('AnalyticsEngine — getTimeseriesMetrics', () => {
  it('retorna série temporal com granularidade correta (hour)', async () => {
    const result = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG,
      projectId: TEST_PROJECT,
      metric: 'pageviews',
      interval: '1h',
      dateFrom: subDays(new Date(), 1),
      dateTo: new Date(),
    });

    expect(result.length).toBe(24); // 24 horas — WITH FILL garante sem gaps
    result.forEach(r => {
      expect(r.period).toBeInstanceOf(Date);
      expect(r.value).toBeGreaterThanOrEqual(0);
    });
  });

  it('retorna série temporal com granularidade day', async () => {
    const result = await engine.getTimeseriesMetrics({
      orgId: TEST_ORG,
      projectId: TEST_PROJECT,
      metric: 'unique_visitors',
      interval: '1d',
      dateFrom: subDays(new Date(), 7),
      dateTo: new Date(),
    });

    expect(result.length).toBe(7); // 7 dias — WITH FILL garante sem gaps
  });

  it('aplica filtros de propriedade corretamente', async () => {
    const now = new Date();
    const sevenDaysAgo = subDays(now, 7);

    const [withFilter, withoutFilter] = await Promise.all([
      engine.getTimeseriesMetrics({
        orgId: TEST_ORG,
        projectId: TEST_PROJECT,
        metric: 'pageviews',
        interval: '1d',
        dateFrom: sevenDaysAgo,
        dateTo: now,
        filters: [{ field: 'country_code', operator: 'eq', value: 'US' }],
      }),
      engine.getTimeseriesMetrics({
        orgId: TEST_ORG,
        projectId: TEST_PROJECT,
        metric: 'pageviews',
        interval: '1d',
        dateFrom: sevenDaysAgo,
        dateTo: now,
      }),
    ]);

    const totalFiltered = withFilter.reduce((sum, r) => sum + r.value, 0);
    const totalAll = withoutFilter.reduce((sum, r) => sum + r.value, 0);
    expect(totalFiltered).toBeLessThanOrEqual(totalAll);
  });

  it('completa em < 500ms para dataset de 10k eventos', async () => {
    const start = performance.now();
    await engine.getTimeseriesMetrics({
      orgId: TEST_ORG,
      projectId: TEST_PROJECT,
      metric: 'pageviews',
      interval: '1h',
      dateFrom: subDays(new Date(), 1),
      dateTo: new Date(),
    });
    expect(performance.now() - start).toBeLessThan(500);
  });
});
