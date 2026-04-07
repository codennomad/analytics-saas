import crypto from 'crypto';
import { ClickHouseClient, type ClickHouseEvent } from '../../apps/ingest/src/services/clickhouse';

export interface SeedClickHouseEventsOpts {
  orgId: string;
  projectId: string;
  count: number;
  dateRange: { from: Date; to: Date };
}

const COUNTRY_CODES = ['US', 'US', 'US', 'US', 'US', 'US', 'US', 'DE', 'GB', 'FR'];
const DEVICE_TYPES = ['desktop', 'mobile', 'tablet'];

/**
 * Seeds the ClickHouse `events` table directly (bypassing the ingest app).
 * ClickHouse materialized views fire automatically on INSERT, so
 * `events_hourly_mv` and `events_daily_mv` are also populated.
 *
 * Events are distributed uniformly over the given dateRange.
 */
export async function seedClickHouseEvents(
  ch: ClickHouseClient,
  opts: SeedClickHouseEventsOpts,
): Promise<void> {
  const { orgId, projectId, count, dateRange } = opts;
  const rangeMs = dateRange.to.getTime() - dateRange.from.getTime();

  const BATCH_SIZE = 500;
  const batches = Math.ceil(count / BATCH_SIZE);

  for (let b = 0; b < batches; b++) {
    const batchSize = Math.min(BATCH_SIZE, count - b * BATCH_SIZE);

    const events = Array.from({ length: batchSize }, (_, i) => {
      const offset = ((b * BATCH_SIZE + i) / count) * rangeMs;
      const ts = new Date(dateRange.from.getTime() + offset);
      const tsStr = toChDateTime(ts);

      const countryCode = COUNTRY_CODES[Math.floor(Math.random() * COUNTRY_CODES.length)] ?? 'US';
      const deviceType = DEVICE_TYPES[Math.floor(Math.random() * DEVICE_TYPES.length)] ?? 'desktop';

      const ev = {
        organization_id: orgId,
        project_id: projectId,
        event_id: crypto.randomUUID(),
        event_type: 'page_view',
        anonymous_id: crypto.randomUUID(),
        session_id: crypto.randomUUID(),
        properties: '{}',
        country_code: countryCode,
        city: '',
        browser: 'Chrome',
        browser_version: '120',
        os: 'macOS',
        device_type: deviceType,
        referrer: 'https://google.com',
        url: `https://example.com/page-${i}`,
        received_at: tsStr,
        event_at: tsStr,
      } satisfies Omit<ClickHouseEvent, 'user_id'>;
      return ev as ClickHouseEvent;
    });

    await ch.insert('events', events);
  }
}

// ──────────────────────────────────────────────────
// Internal helper: format Date as ClickHouse DateTime64(3) string
// Must include milliseconds: 'YYYY-MM-DD HH:MM:SS.mmm'
// ──────────────────────────────────────────────────
function toChDateTime(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  const ms = String(date.getUTCMilliseconds()).padStart(3, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}.${ms}`;
}
