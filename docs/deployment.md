# Deploying your own copy

Configure `VITE_SITE_URL`, the D1 database id and Worker secrets as described in
[Development and configuration](./development.md#configuration) before deploying. For alert email
delivery, see [Listing alerts](./listing-alerts.md).

## Optional IndexNow

Apply the D1 migrations, including `0005_sitemap_indexnow.sql`, `0006_indexnow_pending.sql` and
`0009_seller_discovery.sql` (0007/0008 are retired intermediate recrawl migrations). Sitemaps
work without IndexNow. To enable notifications, configure `VITE_SITE_URL` for the canonical HTTPS deployment
and set the `production` GitHub environment secret `INDEXNOW_KEY` before deploying
(`openssl rand -hex 16 | gh secret set INDEXNOW_KEY --env production`). For manual deployments
use `bunx wrangler secret put INDEXNOW_KEY`. Use a fresh, dedicated
verification token (8–128 ASCII letters, digits or hyphens). Its `/<key>.txt` file is publicly
readable as required by IndexNow. To disable submissions, remove both the GitHub secret and
the Worker binding; Wrangler preserves omitted secrets. This does not
submit URLs to Google; keep `/sitemap.xml` registered in Search Console.

## Profile-level seller discovery

Signed-in owners can enable **Profile indexing** in Account → Profile for their own public
Premium seller profile. The profile requires active public listings. Enabling marks the profile
page indexable, snapshots up to 1,000 of its public ad URLs and serves the profile pair plus those
ad URLs in `/sitemap-sellers.xml` (linked from `/sitemap.xml` while fresh). Disabling removes the
snapshot and returns the page to `noindex, follow`.

The scheduled Worker refreshes at most two due profiles per five-minute run (due after 12 hours,
oldest attempt first) using public seller-profile data only. It never polls private accounts or
the catalog. New ad URLs and the profile pair are submitted through the optional IndexNow path;
delivery is best effort and queued retries happen opportunistically. Snapshots older than seven
days are omitted from the seller sitemap. The global cap is 100 opted-in profiles; each snapshot
keeps at most 1,000 ads (newest ids). The seller sitemap splits its 10,000 ad-URL budget evenly
across fresh opted-in profiles (up to 1,000 each) and always lists every fresh profile pair. No
search engine—including Google—is guaranteed to index the profile or its listings; keep
`/sitemap.xml` and `/sitemap-sellers.xml` reachable for crawlers.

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
