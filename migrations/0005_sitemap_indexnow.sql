-- Bounded sitemap observations and opt-in IndexNow bookkeeping.
-- Timestamps are integer epoch milliseconds. Only public numeric ad ids,
-- canonical static paths and generated absolute URLs are stored; no listing
-- content, account data or request headers are persisted.

-- Recent public ad ids observed from real canonical ad HTML GET responses.
CREATE TABLE IF NOT EXISTS sitemap_ad_observations (
  ad_id INTEGER PRIMARY KEY,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sitemap_ad_observations_last_seen
  ON sitemap_ad_observations (last_seen_at DESC);

-- Short-lived noindex observations for static sitemap paths. A pair is omitted
-- from the static sitemap while either locale is known to be noindex.
CREATE TABLE IF NOT EXISTS sitemap_noindex_observations (
  path TEXT PRIMARY KEY,
  observed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sitemap_noindex_observations_expires
  ON sitemap_noindex_observations (expires_at);

-- Per-URL IndexNow dedupe window and a single global submission cooldown.
CREATE TABLE IF NOT EXISTS indexnow_dedupe (
  url TEXT PRIMARY KEY,
  last_submitted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_indexnow_dedupe_last_submitted
  ON indexnow_dedupe (last_submitted_at);

CREATE TABLE IF NOT EXISTS indexnow_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
