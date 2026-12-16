-- Bounded alert monitoring keeps only the latest observed listing state per
-- (subscription, ad). No price history is stored; rows are overwritten on each
-- successful observation. Timestamps are integer epoch milliseconds.
CREATE TABLE IF NOT EXISTS alert_observations (
  subscription_id TEXT NOT NULL REFERENCES alert_subscriptions(id) ON DELETE CASCADE,
  ad_id INTEGER NOT NULL,
  price_kind TEXT NOT NULL DEFAULT 'unknown',
  price_amount REAL,
  price_currency TEXT NOT NULL DEFAULT 'UNKNOWN',
  title_fp TEXT,
  image_fp TEXT,
  location_fp TEXT,
  published_at TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (subscription_id, ad_id)
);

CREATE INDEX IF NOT EXISTS idx_alert_observations_subscription
  ON alert_observations (subscription_id);

CREATE INDEX IF NOT EXISTS idx_alert_observations_last_seen
  ON alert_observations (last_seen_at);

-- Single-row lease used to prevent overlapping monitor runs. The lease expires
-- automatically if a run crashes before releasing it.
CREATE TABLE IF NOT EXISTS alert_monitor_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  lease_until INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT,
  last_run_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Indexed cleanup paths: old events, stale alert users and active sessions.
CREATE INDEX IF NOT EXISTS idx_alert_events_created_at
  ON alert_events (created_at);

CREATE INDEX IF NOT EXISTS idx_alert_users_updated_at
  ON alert_users (updated_at);

CREATE INDEX IF NOT EXISTS idx_sessions_user_expires
  ON sessions (user_id, expires_at);
