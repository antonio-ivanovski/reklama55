# Deploying your own copy

Configure `VITE_SITE_URL`, the D1 database id and Worker secrets as described in
[Development and configuration](./development.md#configuration) before deploying. For alert email
delivery, see [Listing alerts](./listing-alerts.md).

## Optional IndexNow

Apply `0005_sitemap_indexnow.sql`, `0006_indexnow_pending.sql`,
`0007_ad_recrawl_requests.sql` and `0008_ad_recrawl_requests_owner_scope.sql` with the other D1
migrations. Sitemaps work without IndexNow. To enable notifications, configure `VITE_SITE_URL` for the canonical HTTPS deployment
and set the `production` GitHub environment secret `INDEXNOW_KEY` before deploying
(`openssl rand -hex 16 | gh secret set INDEXNOW_KEY --env production`). For manual deployments
use `bunx wrangler secret put INDEXNOW_KEY`. Use a fresh, dedicated
verification token (8–128 ASCII letters, digits or hyphens). Its `/<key>.txt` file is publicly
readable as required by IndexNow. To disable submissions, remove both the GitHub secret and
the Worker binding; Wrangler preserves omitted secrets. This does not
submit URLs to Google; keep `/sitemap.xml` registered in Search Console.

## Manual Search Console review queue

Signed-in owners can press **Request recrawl** on their own listing in **Account → My ads**. The
request submits both language URLs through IndexNow when configured and records a row in
`ad_recrawl_requests`; Google indexing is not automated, and queued IndexNow retries happen
opportunistically on later page observations. Process pending rows manually in Google
Search Console (URL Inspection → Request Indexing), one action per language URL and within the
daily quota. The queue is bounded (5 open per account, 50 total, 7-day per-listing/account
cooldown; open rows expire after 30 days).

List the oldest pending requests (run against the deployment's D1 database):

```bash
bunx wrangler d1 execute reklama55-accounts --remote --command "
SELECT id, ad_id, requested_at, index_now_result
FROM ad_recrawl_requests
WHERE completed_at IS NULL
ORDER BY requested_at ASC, id ASC
LIMIT 50"
```

For each row, request the public `/mk/ad/<ad_id>` and `/en/ad/<ad_id>` URLs on the deployment
origin. Mark the row complete after the manual review:

```bash
bunx wrangler d1 execute reklama55-accounts --remote --command "
UPDATE ad_recrawl_requests
SET completed_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id = <row_id>"
```

Open rows older than 30 days and completed rows older than 30 days are removed by the scheduled
Worker cleanup; total retained rows are capped at 5,000 by trimming completed rows (checked on
the first five-minute cron tick of each hour), so pending rows are never evicted by that cap.
Removing the request row does not undo IndexNow submissions.

## CI/CD

CI/CD lives in `.github/workflows/ci.yml`:

- **Pull requests** run `verify`: `bun run check`, `bun run typecheck:official`, `bun test`,
  `bun run build`, and `bun run check:client-secrets` (scans `dist/client` for server secrets and
  internal upstream URLs without echoing matches).
- **Pushes to `main`** (and manual `workflow_dispatch` runs on `main`) run `verify`, build with
  `VITE_SITE_URL`, rescan the client bundle, inject the D1 database id into the generated
  `dist/server/wrangler.json`, apply pending D1 migrations, deploy with
  `wrangler deploy --config dist/server/wrangler.json`, then run the bounded post-deploy
  `bun run smoke:deploy` check against `SITE_URL` (`/api/v1/meta`, `POST /mcp` ping, `/llms.txt`,
  `/sitemap.xml`; retries across cold starts, logs only endpoint names/status).

Repository secrets used by the deploy job: `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit,
Containers: Edit, D1: Edit, Account Settings: Read), `CLOUDFLARE_ACCOUNT_ID`, and
`CLOUDFLARE_D1_DATABASE_ID`. A repository variable `SITE_URL` supplies `VITE_SITE_URL` for the
build; the deploy job validates it with `scripts/check-site-url.mjs` and fails rather than shipping
placeholder `.example` canonical/Open Graph URLs. `bun run deploy` also runs the site-URL guard,
build, and client-secret scan before deploying.

## Manual local deploy

For a manual local deploy (requires Docker for the container image), create the D1 database, put its
id in `wrangler.jsonc` locally, set the Worker secrets and run `bun run deploy`:

```bash
bunx wrangler d1 create reklama55-accounts
bun run db:migrate:local
bunx wrangler d1 migrations apply reklama55-accounts --remote
printf '%s' "$(openssl rand -hex 32)" | bunx wrangler secret put UPSTREAM_PROXY_TOKEN
# optional: decouple session-key rotation from the proxy token
# printf '%s' "$(openssl rand -base64 32)" | bunx wrangler secret put SESSION_ENCRYPTION_KEY
VITE_SITE_URL=https://your-demo.example bun run deploy
```

After a deploy, container provisioning can take a few minutes before requests succeed.
