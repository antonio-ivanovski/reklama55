-- Opt-in listing and saved-search alerts: account preferences, subscriptions
-- and in-app/email event inbox. All timestamps are integer epoch milliseconds.
-- Subscription ids and event ids are UUID strings; user_id/ad_id stay numeric.
-- Deleting a user removes subscriptions and their events (FK cascade).
-- Price history is never stored: event payloads only describe a single change.
CREATE TABLE IF NOT EXISTS alert_users (
  user_id INTEGER PRIMARY KEY,
  email TEXT,
  locale TEXT NOT NULL DEFAULT 'mk',
  email_enabled INTEGER NOT NULL DEFAULT 1,
  in_app_enabled INTEGER NOT NULL DEFAULT 1,
  immediate INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_subscriptions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES alert_users(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ad', 'search')),
  target TEXT NOT NULL,
  label TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('drop', 'change', 'target', 'added', 'search')),
  threshold REAL,
  currency TEXT,
  email_enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  next_check INTEGER NOT NULL DEFAULT 0,
  initialized INTEGER NOT NULL DEFAULT 0,
  misses INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, kind, target)
);

CREATE INDEX IF NOT EXISTS idx_alert_subscriptions_user
  ON alert_subscriptions (user_id, kind);
CREATE INDEX IF NOT EXISTS idx_alert_subscriptions_due
  ON alert_subscriptions (next_check);

CREATE TABLE IF NOT EXISTS alert_events (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES alert_users(user_id) ON DELETE CASCADE,
  subscription_id TEXT NOT NULL REFERENCES alert_subscriptions(id) ON DELETE CASCADE,
  ad_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (
    type IN ('drop', 'rise', 'target', 'added', 'new', 'budget')
  ),
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  in_app INTEGER NOT NULL DEFAULT 1,
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    email_status IN ('pending', 'disabled', 'sending', 'sent', 'failed')
  ),
  attempts INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0,
  dedupe_key TEXT NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_alert_events_user
  ON alert_events (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_alert_events_subscription
  ON alert_events (subscription_id);
CREATE INDEX IF NOT EXISTS idx_alert_events_retry
  ON alert_events (email_status, retry_at);
