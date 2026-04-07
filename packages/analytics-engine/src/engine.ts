// ────────────────────────────────────────────────────────────────
// AnalyticsEngine — queries ClickHouse materialized views
// ────────────────────────────────────────────────────────────────

import { chQuery, fromChDateTime, toChDateTime } from './clickhouse';
import type { MetricFilter, TimeseriesOptions, TimeseriesPoint } from './types';

export class AnalyticsEngine {
  constructor(private readonly clickhouseUrl: string) {}

  async getTimeseriesMetrics(opts: TimeseriesOptions): Promise<TimeseriesPoint[]> {
    const { orgId, projectId, metric, interval, dateFrom, dateTo, filters = [] } = opts;

    // Choose MV and period column based on interval
    const table = interval === '1h' ? 'events_hourly_mv' : 'events_daily_mv';
    const periodCol = interval === '1h' ? 'hour' : 'day';
    const truncFn = interval === '1h' ? 'toStartOfHour' : 'toStartOfDay';
    const stepExpr = interval === '1h' ? 'toIntervalHour(1)' : 'toIntervalDay(1)';

    // Metric aggregation expression
    const metricExpr =
      metric === 'pageviews'
        ? 'sum(event_count)'
        : metric === 'unique_visitors'
          ? 'sum(unique_visitors)'
          : 'sum(sessions)';

    const fromStr = toChDateTime(dateFrom);
    const toStr = toChDateTime(dateTo);

    // Build WHERE clauses
    const whereClauses: string[] = [
      `organization_id = '${orgId}'`,
      `project_id = '${projectId}'`,
      `${periodCol} >= ${truncFn}(toDateTime('${fromStr}'))`,
      `${periodCol} < ${truncFn}(toDateTime('${toStr}'))`,
    ];

    for (const f of filters) {
      whereClauses.push(this.buildFilterClause(f));
    }

    const sql = `
SELECT
  ${periodCol} AS period,
  ${metricExpr} AS value
FROM ${table}
WHERE ${whereClauses.join('\n  AND ')}
GROUP BY period
ORDER BY period ASC WITH FILL
  FROM ${truncFn}(toDateTime('${fromStr}'))
  TO ${truncFn}(toDateTime('${toStr}'))
  STEP ${stepExpr}
`;

    const rows = await chQuery<{ period: string; value: string }>(this.clickhouseUrl, sql);

    return rows.map(r => ({
      period: fromChDateTime(r.period),
      value: Number(r.value),
    }));
  }

  private buildFilterClause(f: MetricFilter): string {
    const op = f.operator === 'eq' ? '=' : '!=';
    // Escape single quotes in value to prevent SQL injection
    const safe = f.value.replace(/'/g, "\\'");
    return `${f.field} ${op} '${safe}'`;
  }
}
