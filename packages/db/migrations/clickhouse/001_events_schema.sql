-- ClickHouse schema for events (analytics OLAP)
-- Migration 001: Events table + materialized views

CREATE TABLE IF NOT EXISTS events (
  organization_id     UUID,
  project_id          UUID,
  event_id            UUID DEFAULT generateUUIDv4(),
  event_type          LowCardinality(String),
  anonymous_id        String,
  user_id             Nullable(String),
  session_id          Nullable(String),

  -- Event properties (ZSTD compressed)
  properties          String CODEC(ZSTD(3)),

  -- Enriched context
  country_code        LowCardinality(FixedString(2)),
  city                LowCardinality(String),
  browser             LowCardinality(String),
  browser_version     String,
  os                  LowCardinality(String),
  device_type         LowCardinality(Enum8('desktop'=1,'mobile'=2,'tablet'=3,'bot'=4,'unknown'=5)),
  referrer            String CODEC(ZSTD(3)),
  url                 String CODEC(ZSTD(3)),

  -- Timestamps
  received_at         DateTime64(3, 'UTC'),
  event_at            DateTime64(3, 'UTC'),

  -- Bloom filter indexes for high-cardinality fields
  INDEX idx_user_id user_id TYPE bloom_filter(0.01) GRANULARITY 1,
  INDEX idx_event_type event_type TYPE set(100) GRANULARITY 1

) ENGINE = MergeTree()
PARTITION BY (toYYYYMM(event_at))
ORDER BY (organization_id, project_id, event_at, event_type)
TTL event_at + INTERVAL 90 DAY DELETE
SETTINGS index_granularity = 8192, allow_nullable_key = 1;

-- Materialized view: hourly aggregates for dashboard performance
CREATE MATERIALIZED VIEW IF NOT EXISTS events_hourly_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(hour)
ORDER BY (organization_id, project_id, hour, event_type, country_code, device_type)
AS SELECT
  organization_id,
  project_id,
  toStartOfHour(event_at) AS hour,
  event_type,
  country_code,
  device_type,
  count() AS event_count,
  uniqCombined(user_id) AS unique_users,
  uniqCombined(anonymous_id) AS unique_visitors,
  uniqCombined(session_id) AS sessions
FROM events
GROUP BY 1, 2, 3, 4, 5, 6;

-- Materialized view: daily aggregates for long-range queries
CREATE MATERIALIZED VIEW IF NOT EXISTS events_daily_mv
ENGINE = SummingMergeTree()
PARTITION BY toYYYYMM(day)
ORDER BY (organization_id, project_id, day, event_type, country_code, device_type)
AS SELECT
  organization_id,
  project_id,
  toStartOfDay(event_at) AS day,
  event_type,
  country_code,
  device_type,
  count() AS event_count,
  uniqCombined(user_id) AS unique_users,
  uniqCombined(anonymous_id) AS unique_visitors,
  uniqCombined(session_id) AS sessions
FROM events
GROUP BY 1, 2, 3, 4, 5, 6;
