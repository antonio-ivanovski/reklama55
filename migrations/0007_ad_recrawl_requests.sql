-- Owner-initiated recrawl requests and the manual Google Search Console review queue.
-- Timestamps are integer epoch milliseconds. Rows store only numeric ad/account ids,
-- timestamps and the bounded IndexNow outcome; no listing content, tokens, emails or
-- request headers are persisted.

CREATE TABLE IF NOT EXISTS ad_recrawl_requests (
  id INTEGER PRIMARY KEY,
  ad_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER,
  index_now_result TEXT
);

-- At most one open request per ad, enforced independently of application checks.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_recrawl_requests_open_ad
  ON ad_recrawl_requests (ad_id)
  WHERE completed_at IS NULL;

-- Latest request lookup, cooldown checks and per-ad state merges.
CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_ad_requested
  ON ad_recrawl_requests (ad_id, requested_at DESC, id DESC);

-- Per-account open request cap.
CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_account_open
  ON ad_recrawl_requests (user_id)
  WHERE completed_at IS NULL;

-- Operator queue in oldest-first order and global open cap.
CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_open_queue
  ON ad_recrawl_requests (requested_at, id)
  WHERE completed_at IS NULL;

-- Completed-row retention cleanup.
CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_completed
  ON ad_recrawl_requests (completed_at)
  WHERE completed_at IS NOT NULL;

-- Overall retention and hard row cap cleanup.
CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_requested
  ON ad_recrawl_requests (requested_at, id);
