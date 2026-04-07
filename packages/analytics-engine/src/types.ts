// ────────────────────────────────────────────────────────────────
// Shared types for AnalyticsEngine
// ────────────────────────────────────────────────────────────────

export type Metric = 'pageviews' | 'unique_visitors' | 'sessions';
export type Interval = '1h' | '1d';
export type FilterOperator = 'eq' | 'neq';

export interface MetricFilter {
  field: string;
  operator: FilterOperator;
  value: string;
}

export interface TimeseriesPoint {
  period: Date;
  value: number;
}

export interface TimeseriesOptions {
  orgId: string;
  projectId: string;
  metric: Metric;
  interval: Interval;
  dateFrom: Date;
  dateTo: Date;
  filters?: MetricFilter[];
}
