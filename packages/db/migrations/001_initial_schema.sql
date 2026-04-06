-- Migration 001: Initial schema with RLS policies
-- Reversible: see 001_initial_schema.down.sql

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
CREATE TYPE plan AS ENUM ('free', 'pro', 'enterprise');
CREATE TYPE role AS ENUM ('owner', 'admin', 'editor', 'viewer', 'billing');
CREATE TYPE alert_operator AS ENUM ('gt', 'lt', 'eq', 'gte', 'lte');
CREATE TYPE alert_status AS ENUM ('ok', 'triggered', 'muted');
CREATE TYPE alert_metric AS ENUM ('pageviews', 'unique_visitors', 'sessions', 'bounce_rate', 'error_rate', 'custom');

-- Organizations
CREATE TABLE organizations (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                     VARCHAR(63) NOT NULL UNIQUE,
  name                     VARCHAR(255) NOT NULL,
  plan                     plan NOT NULL DEFAULT 'free',
  stripe_customer_id       VARCHAR(255),
  stripe_subscription_id   VARCHAR(255),
  stripe_subscription_item_id VARCHAR(255),
  billing_email            VARCHAR(255) NOT NULL,
  settings                 JSONB NOT NULL DEFAULT '{}',
  monthly_event_quota      INTEGER NOT NULL DEFAULT 100000,
  retention_days           INTEGER NOT NULL DEFAULT 30,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at               TIMESTAMPTZ
);

CREATE INDEX idx_organizations_slug ON organizations(slug);
CREATE INDEX idx_organizations_stripe_customer ON organizations(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- Users
CREATE TABLE users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email             VARCHAR(255) NOT NULL UNIQUE,
  name              VARCHAR(255) NOT NULL,
  password_hash     TEXT NOT NULL,
  role              role NOT NULL DEFAULT 'viewer',
  email_verified_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at        TIMESTAMPTZ
);

CREATE INDEX idx_users_organization ON users(organization_id, created_at);
CREATE INDEX idx_users_email ON users(email);

-- Sessions
CREATE TABLE sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  expires_at         TIMESTAMPTZ NOT NULL,
  user_agent         TEXT,
  ip_address         VARCHAR(45),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at         TIMESTAMPTZ
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_refresh_token ON sessions(refresh_token_hash);

-- Password Reset Tokens
CREATE TABLE password_reset_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Projects
CREATE TABLE projects (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            VARCHAR(255) NOT NULL,
  slug            VARCHAR(63) NOT NULL,
  description     TEXT,
  allowed_origins JSONB NOT NULL DEFAULT '[]',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  UNIQUE(organization_id, slug)
);

CREATE INDEX idx_projects_organization ON projects(organization_id, created_at);

-- API Keys
CREATE TABLE api_keys (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name         VARCHAR(100) NOT NULL DEFAULT 'Default',
  key_hash     TEXT NOT NULL UNIQUE,
  key_prefix   VARCHAR(10) NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at TIMESTAMPTZ,
  expires_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at   TIMESTAMPTZ
);

CREATE INDEX idx_api_keys_project ON api_keys(project_id);
CREATE INDEX idx_api_keys_hash ON api_keys(key_hash);

-- Alerts
CREATE TABLE alerts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id            UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name                  VARCHAR(255) NOT NULL,
  metric                alert_metric NOT NULL,
  operator              alert_operator NOT NULL,
  threshold             REAL NOT NULL,
  interval_minutes      INTEGER NOT NULL DEFAULT 5,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  status                alert_status NOT NULL DEFAULT 'ok',
  notification_channels TEXT[] NOT NULL DEFAULT '{}',
  webhook_url           TEXT,
  last_triggered_at     TIMESTAMPTZ,
  next_evaluation_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alerts_project ON alerts(project_id);
CREATE INDEX idx_alerts_evaluation ON alerts(next_evaluation_at) WHERE is_active = TRUE;

-- Stripe Webhook Events (idempotency table)
CREATE TABLE stripe_webhook_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stripe_event_id VARCHAR(255) NOT NULL UNIQUE,
  type            VARCHAR(100) NOT NULL,
  processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stripe_events_id ON stripe_webhook_events(stripe_event_id);

-- Usage Records
CREATE TABLE usage_records (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  month                   VARCHAR(7) NOT NULL,
  event_count             INTEGER NOT NULL DEFAULT 0,
  stripe_usage_record_id  VARCHAR(255),
  reported_at             TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, month)
);

CREATE INDEX idx_usage_records_org_month ON usage_records(organization_id, month);

-- Audit Logs
CREATE TABLE audit_logs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  user_id         UUID,
  action          VARCHAR(100) NOT NULL,
  resource_type   VARCHAR(50) NOT NULL,
  resource_id     VARCHAR(255),
  ip_address      VARCHAR(45),
  user_agent      TEXT,
  metadata        TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_org ON audit_logs(organization_id, created_at);

-- Member Invites
CREATE TABLE member_invites (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email           VARCHAR(255) NOT NULL,
  role            VARCHAR(20) NOT NULL DEFAULT 'viewer',
  token_hash      TEXT NOT NULL UNIQUE,
  invited_by_id   UUID NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  accepted_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Data Exports
CREATE TABLE data_exports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL,
  requested_by_id UUID NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'pending',
  format          VARCHAR(10) NOT NULL DEFAULT 'csv',
  storage_key     VARCHAR(500),
  download_url    TEXT,
  row_count       INTEGER,
  file_size_bytes INTEGER,
  expires_at      TIMESTAMPTZ,
  error_message   TEXT,
  is_sensitive    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at    TIMESTAMPTZ
);

-- ===================================================
-- ROW LEVEL SECURITY POLICIES
-- ===================================================

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_projects ON projects
  USING (organization_id = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_api_keys ON api_keys
  USING (project_id IN (
    SELECT id FROM projects WHERE organization_id = current_setting('app.current_org_id', true)::uuid
  ));

ALTER TABLE alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_alerts ON alerts
  USING (project_id IN (
    SELECT id FROM projects WHERE organization_id = current_setting('app.current_org_id', true)::uuid
  ));

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
  USING (organization_id = current_setting('app.current_org_id', true)::uuid);

ALTER TABLE data_exports ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_data_exports ON data_exports
  USING (organization_id = current_setting('app.current_org_id', true)::uuid);

-- Function to update updated_at automatically
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_organizations_updated_at BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_projects_updated_at BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_alerts_updated_at BEFORE UPDATE ON alerts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_usage_records_updated_at BEFORE UPDATE ON usage_records
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
