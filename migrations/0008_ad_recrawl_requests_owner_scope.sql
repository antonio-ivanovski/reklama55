-- Scope one open recrawl request and the latest-request lookup per ad and
-- owner, so a new owner is not blocked by a previous owner's row. Applies
-- after 0007 on both fresh and existing databases.

DROP INDEX IF EXISTS idx_ad_recrawl_requests_open_ad;
DROP INDEX IF EXISTS idx_ad_recrawl_requests_ad_requested;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ad_recrawl_requests_open_ad_user
  ON ad_recrawl_requests (ad_id, user_id)
  WHERE completed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ad_recrawl_requests_ad_user_latest
  ON ad_recrawl_requests (ad_id, user_id, id DESC);
