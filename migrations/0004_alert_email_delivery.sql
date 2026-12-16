-- Alert email delivery support tables.
-- Core alert tables live in 0002_alerts.sql; alert_users/alert_subscriptions/alert_events
-- keep their epoch-millisecond timestamps and are not altered here.

-- Permanent recipient suppressions (bounces) keyed by SHA-256 of the normalized address.
CREATE TABLE IF NOT EXISTS alert_email_suppressions (
  address_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Small delivery bookkeeping store, e.g. daily digest claims per user/local date.
CREATE TABLE IF NOT EXISTS alert_email_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alert_email_state_updated
  ON alert_email_state (updated_at);
