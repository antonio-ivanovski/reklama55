-- Profile-level search discovery opt-in, bounded snapshots of each opted-in
-- seller's public ads and the removed per-ad recrawl queue. Timestamps are
-- epoch milliseconds. Rows store only numeric ids, timestamps and counts; no
-- listing content, tokens, emails or contact details are persisted.

CREATE TABLE IF NOT EXISTS seller_discovery_profiles (
  seller_id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE,
  enabled_at INTEGER NOT NULL,
  attempted_at INTEGER,
  synced_at INTEGER,
  ads_count INTEGER NOT NULL DEFAULT 0
);

-- Refresh scheduler order (least recently attempted first).
CREATE INDEX IF NOT EXISTS idx_seller_discovery_profiles_due
  ON seller_discovery_profiles (attempted_at, seller_id);

-- Sitemap freshness lookup.
CREATE INDEX IF NOT EXISTS idx_seller_discovery_profiles_synced
  ON seller_discovery_profiles (synced_at, enabled_at, seller_id);

CREATE TABLE IF NOT EXISTS seller_discovery_ads (
  seller_id INTEGER NOT NULL,
  ad_id INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (seller_id, ad_id)
);

-- The per-ad recrawl queue was replaced by profile-level discovery opt-in.
DROP TABLE IF EXISTS ad_recrawl_requests;
