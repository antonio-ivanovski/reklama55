-- Bounded pending IndexNow queue for throttled or failed submissions.
-- Only generated canonical absolute URLs (re-validated against the configured
-- allowlist on drain) and epoch-millisecond queue timestamps are stored; no
-- listing content, account data or request headers are persisted.

CREATE TABLE IF NOT EXISTS indexnow_pending (
  id INTEGER PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  queued_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_indexnow_pending_fifo
  ON indexnow_pending (queued_at, id);
