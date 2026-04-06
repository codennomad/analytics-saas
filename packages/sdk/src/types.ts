export interface AnalyticsConfig {
  /** API key for the project (required). */
  apiKey: string;
  /** Ingest endpoint URL (required). */
  endpoint: string;
  /** Max events per batch before triggering flush. Default: 50 */
  maxBatchSize?: number;
  /** Interval in ms between automatic flushes. Default: 3000 */
  flushInterval?: number;
  /** Enable debug logging. Default: false */
  debug?: boolean;
}

export interface EventPayload {
  type: string;
  event?: string;
  userId?: string;
  anonymousId?: string;
  name?: string;
  properties?: Record<string, unknown>;
  traits?: Record<string, unknown>;
  timestamp: string;
}
