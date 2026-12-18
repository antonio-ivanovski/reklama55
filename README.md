# reklama55

**reklama55 is an independent, non-commercial experiment** exploring a modern bilingual
(Macedonian / English) classifieds interface for North Macedonia. It is built with TanStack Start
and React 19 on Cloudflare Workers, and uses listing data made available through the Reklama5 API.
Macedonian is the default UI language; English is secondary.

> **With thanks to the Reklama5 team.** This project would not exist without their work on the
> Reklama5 service and API. reklama55 is not affiliated with, sponsored by, or endorsed by
> Reklama5. Listings, content, the Reklama5 name and trademarks remain those of Reklama5 and their
> respective owners. For authoritative listings, account management, posting, payments or paid
> services, use the official [Reklama5 site](https://reklama5.mk).

**This is an experiment, not a product.** There are no ads, subscriptions, fees, paid placements,
sale of data, or plans to monetize the project. Promoted labels in the interface only reflect
listing data from Reklama5; reklama55 does not sell promotion. The full notice and attribution are
available in the app at `/{locale}/notice` (linked from the footer). The experiment may change,
break, or be unavailable at any time, and has no SLA.

## Explore

- **Browse & search:** MK/EN home, live search with keyword text plus explicit category, city,
  price, sort and pagination, ad detail with gallery, seller contact reveal and similar ads. Natural
  language discovery is handled by the AI assistant.
- **Filters & listing rows:** schema-driven per-category filters with 4-level category cascade,
  searchable picker, range pairs, comboboxes and brand → model dependencies; rows are the default
  result view (`view=grid` optional), with progressive low-res → full-res galleries, lightbox,
  semantic spec presentation and summaries-only SSR with lazy row enrichment.
- **Local-first saved & compare:** IndexedDB store with localStorage fallback, a v3 `__localStore`
  merge envelope (per-key revision stamps/tombstones, bounded pruning), newest-candidate recovery
  and per-key cross-tab merging for saved ads/notes, collections, saved searches, recent searches,
  drafts, import/export, and compare of up to four listings at `/{locale}/compare?ids=…`. Quota
  failures prune ephemeral history before failing, and durable write failures surface a global
  notice with retry instead of silently losing changes. Signed-in saved items stay in step with the
  Reklama5 account automatically on page open and periodic background refresh, with pending local
  additions preserved, state ownership detached on sign-out/account switch, and sync status/retry
  shown on the saved page.
- **PWA:** manifest, app icons, offline shell and a hand-written service worker with revisioned
  caches (`reklama55-*` v3 plus a content-hash build revision) that precache critical shell assets
  and optionally icons/manifest, cache allowlisted 200 HTML route shells only (never `/api/*`,
  server functions, or cross-origin data), keep illustrations/logos in a bounded 160-entry runtime
  cache, and fall back to cached shells/offline page after a 4 s navigation timeout. Updates wait
  for a user-confirmed refresh that flushes local writes before activating the waiting worker (no
  automatic `skipWaiting` or forced reload).
- **Performance:** summaries-only SSR with lazy client row enrichment, lean search/ad/hub page
  payloads (no duplicated `items`; similar ads load separately), responsive `srcset` images,
  viewport-gated price context, delayed gallery thumbnails, memoized specs and narrow local-store
  subscriptions, lazy-loaded global WebMCP tools only when supported, preloaded Cyrillic/Latin font
  subsets, and 30 s intent-preload stale time with heavy search/ad/hub routes opting out of loader
  preload.
- **Agent layer:** AI assistant chat at `/{locale}/agent` (streaming responses, structured tool
  calls, listing cards, save/compare actions, local history) with contextual "Ask assistant" entry
  points on search and listing pages; page-scoped WebMCP tools and playground at
  `/{locale}/agent/playground`; public read-only REST `/api/v1/*`, OpenAPI 3.1 at
  `/api/openapi.json` and `/openapi.json`, `/llms.txt`, `/robots.txt`, static `/sitemap.xml`, and
  stateless read-only `/mcp` (nine default public tools; opt-in `ask_reklama55` delegation only
  via server-only `MCP_ASK_ENABLED=true|1`, off by default). Account, messaging, posting and write
  actions are not exposed as agent tools, and public API/MCP responses never include seller contact
  details.
- **Visual exploration:** custom ink+tone category illustrations (382 level-1/2 glyphs covering the
  live taxonomy via a generated manifest and semantic level-3/4 mapping), subject glyphs, nine
  car body silhouettes, monochrome brand marks from Simple Icons with monogram fallback, compact home
  tiles, BrowseRail category tabs, schema-driven hero quick filters, price/m² and listing cues,
  ad-page price context, category and brand hubs, search suggestions, recently viewed/searches, and
  a persisted €/MKD display toggle (pegged 61.5, `≈` markers).
- **Optional account & posting flows:** same-origin `/api/v1/account/*` server BFF on Cloudflare D1
  sessions with AES-GCM encrypted session tokens, 7-day sliding sessions capped at 30 days
  absolute, CSRF checks, streaming bounded request bodies (32 KB JSON, 7 MB upload) and fail-closed
  auth rate limits. Includes login/register/forgot-password, profile edit and password change
  (revoking other sessions for the same user), automatic favorites/saved-search resync, messages,
  my ads, and a dynamic posting/edit wizard with image upload, draft autosave,
  preview and delete. Passwords are never stored by reklama55. Account deletion, premium features
  and payments remain on the official Reklama5 site.

## Develop

```bash
bun install
bun run dev        # Vite + workerd, port 3000 (Vite picks the next free port)
```

Local development calls Reklama5 directly (`UPSTREAM_TRANSPORT=direct`) via an ignored `.dev.vars`.
Copy `.dev.vars.example` to `.dev.vars` if you need to recreate it. No Docker is needed for dev or
preview: `wrangler.jsonc` sets `dev.enable_containers: false`, so Vite skips building/starting the
upstream proxy container. Docker is only used when deploying the proxy container image.

```bash
bun run check      # oxfmt --check + oxlint type-aware (tsrs-lint) + tsrs --noEmit --fast
bun run typecheck:official  # official TypeScript parity check
bun test           # Bun test + React Testing Library + happy-dom (+ Python proxy allowlist tests)
bun run build      # Vite production build + scripts/build-sw.mjs (injects precache + revision into dist/client/sw.js)
bun run check:client-secrets  # scan dist/client for server secrets/internal upstream endpoints
bun run preview    # preview the built Worker
bun run smoke:deploy          # post-deploy smoke checks (SITE_URL=https://your-demo.example)
bun run db:migrate:local   # apply D1 account-session migrations to local .wrangler state
```

## Configuration

- **Public site origin:** set `VITE_SITE_URL` at build time (a public HTTPS origin). It is used for
  canonical links, Open Graph/Twitter URLs, JSON-LD, OpenAPI `servers` and discovery output; without
  it local/dev builds use the reserved placeholder `https://reklama55.example`. Deploy builds are
  guarded by `scripts/check-site-url.mjs` and fail if the variable is missing or a placeholder;
  `/sitemap.xml` and `/robots.txt` derive their origin from the incoming request host.
- **D1 database id:** `wrangler.jsonc` contains a placeholder `database_id`. For local deploys, fill
  in the id returned by `wrangler d1 create reklama55-accounts` without committing it. The deploy
  workflow injects the real id from the `CLOUDFLARE_D1_DATABASE_ID` secret into the generated
  build config (`dist/server/wrangler.json`).
- **Worker secrets:** `UPSTREAM_PROXY_TOKEN` is passed to the proxy container and also derives the
  AES-GCM session key when `SESSION_ENCRYPTION_KEY` is absent (rotating it signs everyone out). The
  AI assistant uses OpenCode Go with `OPENCODE_API_KEY` (model `deepseek-v4.1-flash`, low
  reasoning, stable session id per conversation sent as `x-opencode-session`). Set secrets with
  `wrangler secret put` for production and put local values in ignored `.dev.vars` (see
  `.dev.vars.example`); never commit them. Set `AGENT_ENABLED=false` to disable chat. Public MCP
  `ask_reklama55` delegation is off by default and requires server-only `MCP_ASK_ENABLED=true` (or
  `1`) in addition to `OPENCODE_API_KEY`; the default MCP surface exposes nine read-only tools.

## Deploying your own copy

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

## Upstream proxy

All Reklama5 requests go through `src/server/upstream` behind a small transport seam. Local
development uses direct fetch; deployments can set `UPSTREAM_TRANSPORT=proxy` to route requests
through an allowlisted Python HTTP/1.1 proxy in a Cloudflare Container owned by a Durable Object:

- `containers/upstream-proxy/server.py` — stdlib-only proxy that allows GET/POST to
  `https://reklama5.mk/apiWeb/...` and POST only to the exact upload URL
  `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query), requires `x-proxy-token`, follows no
  redirects, and bounds body sizes and timeouts.
- `src/server/reklama5-proxy.server.ts` — `Reklama5ProxyContainer` Durable Object; verifies the
  shared secret, waits for `/health`, and forwards `/fetch`.
- `src/server/upstream/client.server.ts` — selects `proxy` or `direct` transport; services never care
  which transport is active.
- `src/server.ts` — custom Worker entry exporting the Durable Object, mounting Hono API/discovery/MCP
  routes, and delegating pages to the TanStack Start handler with security headers and `X-Request-Id`.

Requests are cached and bounded, and there is no full-catalog crawler. See
`docs/upstream-api.md` for integration notes and `docs/security.md` for transport and security
controls.

## Docs

- `README.md` — project overview, quickstart and configuration.
- `NOTICE.md` — thanks, non-affiliation, non-commercial statement and license scope.
- `LICENSE` — MIT license for the project's original code and assets.
- `docs/plan.md` — engineering plan, implementation notes and current status.
- `docs/spec.md` — product and implementation specification.
- `docs/api.md` — public REST API, OpenAPI, `/llms.txt`, read-only `/mcp`.
- `docs/agent-tools.md` + `docs/webmcp/schema.json` + `docs/webmcp/evals.json` — WebMCP tool strategy,
  schemas and evaluation cases.
- `docs/security.md` — threat model, headers, rate limits, logging, caching boundaries and disclosure.
- `docs/design.md` — design direction, tokens, iconography and visual assets.
- `docs/skills.md` — tooling skills and engineering guidelines.
- [Reklama5 API integration notes](docs/upstream-api.md) — [raw OpenAPI YAML](docs/reklama5.openapi.yaml)
  · [Open in Swagger Editor](https://editor.swagger.io/?url=https%3A%2F%2Fraw.githubusercontent.com%2Fantonio-ivanovski%2Freklama55%2Fmain%2Fdocs%2Freklama5.openapi.yaml).
- `AGENTS.md` — contributor and coding-agent guide.

## Listing alerts

Signed-in users can watch individual prices or turn on new-match alerts beside a saved search.
The bell opens **Account → Notifications**. Saving an item alone never subscribes anyone.
The first successful check establishes a baseline without sending an alert. Checks cover the
newest page, not the full catalog. Reposted ads with changed IDs are filtered heuristically;
busy searches can miss listings. A deleted saved search and its alert are independent:
remove the alert in Notifications to stop monitoring.

1. Apply the D1 migrations (`bun run db:migrate:local` for development). The Worker runs every
   five minutes, checking due saved searches and watched ads on each run, subject to request
   budgets and backoff. In-app alerts are available around the clock without a sending domain.
2. For live email, onboard a domain in [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/).
   Set Worker secrets `ALERT_FROM` (sender on that domain) and `ALERT_SITE_URL` (the public HTTPS
   origin of the app, which can be a `workers.dev` URL). Leave both unset to disable sending.
   Workers Paid is required for recipients outside your Cloudflare verified destinations.
3. Only a verified account address is eligible. Email alerts and retries run from 09:00 until
   22:00 (Europe/Skopje). Overnight alerts are grouped starting at 09:00. Each recipient gets
   up to 20 events per email; overflow waits for the next eligible run. Email opt-outs do not
   change in-app preferences.

Run `bun test/alert-email-preview.ts` and open `test/alert-email-previews/index.html` for offline
Macedonian and English examples. The fixtures use synthetic listings and never send mail.

## Status & limitations

The project is a working experiment with the features described above. It is not an official
Reklama5 client and is not intended for commercial use.

- WebMCP evaluation cases are included but are not run in CI; they require an external evaluation
  setup.
- Account and write actions are deliberately not agent tools; public API/MCP/WebMCP stay read-only
  and never expose seller contact details.
- Behaviours observed in the Reklama5 integration: post titles stay unchanged after edit (the edit UI
  locks the title), clearing an optional profile field may not clear the stored value at Reklama5,
  forgot-password emails a newly generated password rather than a link, and tiny or invalid images
  are rejected by upload.
- PWA offline support is limited to cached static assets/allowlisted route shells plus local
  saved/compare data; illustration and logo SVGs are not precached and are cached on demand up to
  160 entries. Service worker updates wait for a user-confirmed refresh. CSP still allows
  `'unsafe-inline'` scripts/styles for Start hydration, JSON-LD and React inline styles.
- Scheduled work is limited to opted-in listing and saved-search alerts, delivery and cleanup.
  There is no price history or Web Push.

The source code is available on [GitHub](https://github.com/antonio-ivanovski/reklama55).
Original code and documentation in this repository are available under the [MIT License](./LICENSE).
Reklama5 listings, content and trademarks are not covered by that license; see [NOTICE.md](./NOTICE.md).
