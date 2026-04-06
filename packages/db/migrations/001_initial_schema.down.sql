-- Migration 001 DOWN: Reverter schema inicial

DROP TRIGGER IF EXISTS update_usage_records_updated_at ON usage_records;
DROP TRIGGER IF EXISTS update_alerts_updated_at ON alerts;
DROP TRIGGER IF EXISTS update_projects_updated_at ON projects;
DROP TRIGGER IF EXISTS update_users_updated_at ON users;
DROP TRIGGER IF EXISTS update_organizations_updated_at ON organizations;
DROP FUNCTION IF EXISTS update_updated_at_column();

DROP TABLE IF EXISTS data_exports;
DROP TABLE IF EXISTS member_invites;
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS usage_records;
DROP TABLE IF EXISTS stripe_webhook_events;
DROP TABLE IF EXISTS alerts;
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS projects;
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS organizations;

DROP TYPE IF EXISTS alert_metric;
DROP TYPE IF EXISTS alert_status;
DROP TYPE IF EXISTS alert_operator;
DROP TYPE IF EXISTS role;
DROP TYPE IF EXISTS plan;
