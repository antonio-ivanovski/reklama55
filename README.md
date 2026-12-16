# reklama55

Modern classifieds web app for North Macedonia, built on the Reklama5 mobile API. React 19 + TanStack Start on Cloudflare Workers, Bun, Zod 4, Oxlint/Oxfmt and tsrs. Macedonian default UI, English secondary.

Production URL (earlier foundation deployment): https://reklama55.antonioivanovski.workers.dev. The v1 milestones below are implemented (committed) and await an explicit deploy.

## Develop

```bash
bun install
bun run dev        # Vite + workerd, port 3000 (Vite picks the next free port)
```

Local dev calls Reklama5 directly (`UPSTREAM_TRANSPORT=direct`) via ignored `.dev.vars`. Copy `.dev.vars.example` if you need to recreate it. No Docker is needed for dev or preview: `wrangler.jsonc` sets `dev.enable_containers: false`, so Vite skips building/starting the upstream proxy container. Docker is only used when deploying the proxy container image.

```bash
bun run check      # oxfmt --check + oxlint type-aware (tsrs-lint) + tsrs --noEmit --fast
bun run typecheck:official  # official TypeScript parity check
bun test           # Bun test + React Testing Library + happy-dom
bun run build      # Vite production build + scripts/build-sw.mjs (injects precache into dist/client/sw.js)
bun run preview    # preview the built Worker
```

## Deploy

CI/CD lives in `.github/workflows/ci.yml`:

- **Pull requests** run `verify`: `bun run check`, `bun test`, `bun run build`.
- **Pushes to `main`** (and manual `workflow_dispatch` runs on `main`) run `verify`, then `deploy`
  (`bun run deploy` → build + `wrangler deploy`, which builds/pushes the proxy container image on
  the GitHub runner).

Repository secrets required by the deploy job:

- `CLOUDFLARE_API_TOKEN` — Workers Scripts: Edit, Containers: Edit, Account Settings: Read.
- `CLOUDFLARE_ACCOUNT_ID` — Cloudflare account ID.

`UPSTREAM_PROXY_TOKEN` is not stored in GitHub; it stays a Cloudflare Worker secret. Manual local
deploy still works (requires Docker for the container image):

```bash
bun run cf-typegen # only after changing wrangler bindings/config
bun run deploy     # bun run build (incl. service worker) + wrangler deploy (builds the proxy container image with Docker)
```

First-time setup for a fresh account:

```bash
printf '%s' "$(openssl rand -hex 32)" | bunx wrangler secret put UPSTREAM_PROXY_TOKEN
bun run deploy
```

`UPSTREAM_PROXY_TOKEN` is a Worker secret. It is passed to the proxy container at start and never exposed to browsers. After a deploy, container provisioning can take a few minutes before requests succeed.

## Upstream proxy

Cloudflare Worker edge `fetch()` is challenged by Reklama5 (403, `cf-mitigated: challenge`), while a plain HTTP/1.1 client passes. Production therefore routes API calls through a tiny allowlisted Python HTTP/1.1 proxy in a Cloudflare Container:

- `containers/upstream-proxy/server.py` — stdlib-only proxy; allowlists `https://reklama5.mk/apiWeb/...`, requires `x-proxy-token`, no redirects, bounded bodies/timeouts.
- `src/server/reklama5-proxy.server.ts` — `Reklama5ProxyContainer` Durable Object; lazily starts one `lite` container (`enableInternet: true`, 2 min inactivity timeout), verifies the token, waits for `/health`, forwards `/fetch`.
- `src/server/upstream/client.server.ts` — `UPSTREAM_TRANSPORT=proxy` uses the `REKLAMA5_PROXY` binding; `direct` uses Worker `fetch`. Services never care which transport is active.
- `src/server.ts` — custom Worker entry exporting the Durable Object, mounting Hono API/discovery/MCP routes, and delegating pages to the TanStack Start handler with security headers and `X-Request-Id`.

See `docs/upstream-api.md` for the full investigation and endpoint notes.

## Features

- **Browse & search:** MK/EN home, live search with deterministic bilingual smart query parsing, category/city/price/sort/pagination, ad detail with gallery, seller contact reveal, similar ads.
- **Filters & rows (Milestone A):** schema-driven per-category filters with 4-level category cascade and searchable picker, range pairs, searchable comboboxes, brand → model dependencies; rows are the default result view (`view=grid` optional, remembered in localStorage), with low-res → lazy full-res gallery + lightbox, semantic spec pills, and SSR-first-6 + lazy row enrichment (10-min detail cache, batches ≤8, concurrency 4). Multi-value controls degrade to single-select because upstream ignores repeated/comma values; empty schemas (incl. upstream errorCode 1/404) are cached as empty.
- **Local-first saved & compare (Milestone B):** IndexedDB store with localStorage fallback, cross-tab sync, saved ads/notes, collections, saved searches, recent searches, drafts, export/import/clear, compare up to 4 with shared/different spec highlighting at `/{locale}/compare?ids=…`, saved tabs at `/{locale}/saved`.
- **PWA:** `public/manifest.webmanifest`, PNG icons in `public/icons/`, `public/offline.html`, and a hand-written service worker (`public/sw.template.js`) built into `dist/client/sw.js` by `scripts/build-sw.mjs`. Caches static assets + route shells (`/mk`, `/en`, `/{locale}/saved`, `/{locale}/compare`) on 200 HTML only; never caches `/api/*`, `/_serverFn*`, or cross-origin responses.
- **Agent layer (Milestone C):** page-scoped WebMCP tools driven by `src/lib/agent/*` and implemented in `src/features/agent/tools/*` (global `search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads`; search `get_filter_options`; ad `get_current_ad`, `reveal_seller_contact`; saved `list_saved_ads`, `run_saved_search`), `/agent` playground using real `document.modelContext.getTools()/executeTool()`, public read-only REST `/api/v1/*` + OpenAPI 3.1 at `/api/openapi.json` and `/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, and stateless read-only `/mcp` (JSON-RPC; 5 public tools; no seller contact/PII). SEO metadata/canonical/hreflang/OG and JSON-LD (WebSite/SearchAction, BreadcrumbList, ItemList, Product/Offer) on home/search/ad.
- **Visuals & discovery (2026-12-16):** self-hosted custom ink+tone category illustrations (57 mapped category IDs, `public/illustrations/categories/`), 9 car body-type silhouettes, 83 monochrome Simple Icons brand marks (`public/logos/brands/`, monogram fallback, `THIRD_PARTY_NOTICES.md`); compact 5-column home tiles + all-categories grid; `BrowseRail` top-row category tabs with schema-driven hero quick filters (cars body/brand/fuel, real-estate type/condition, phones/computers/TV/camera brand logos, fashion swatches, bicycles, jobs; 18 category configs); price-per-m², negotiable/new-today/video/report cues, ad price-context card, category hubs (`/{locale}/c/{slug}`), 74 brand hubs (`/{locale}/b/{slug}`), logo-aware search suggestions + zero-result recovery, client-only recently viewed/recent searches, and a persisted €/MKD display toggle (pegged 61.5, `≈` markers).
- **Hardening (Milestone E):** consistent `lucide-react` iconography (categories, filters, specs, shell, states, brand/PWA icons) alongside the custom illustration/logo system, desktop/mobile shell, CSP + HSTS + security headers (`src/server/security.server.ts`), Workers Rate Limiting binding `RATE_LIMITER` (120/60s per IP bucket `api`/`mcp`, fail-open without binding), structured 500 logs with `X-Request-Id`.
- **Accounts & writes:** gated and disabled pending Gate A (no verified upstream auth/write protocol). `src/lib/capabilities.ts` flags are off and `/{locale}/account` is an honest gate page linking to official Reklama5 with no credential forms, sessions, tokens, D1, or writes.

## Docs

- `docs/plan.md` — v1 plan, task checkboxes, current state and open items.
- `docs/spec.md` — v1 product/implementation spec + implementation status.
- `docs/api.md` — public REST API, OpenAPI, `/llms.txt`, read-only `/mcp`.
- `docs/agent-tools.md` + `docs/webmcp/schema.json` + `docs/webmcp/evals.json` — WebMCP tool strategy, schemas and eval cases.
- `docs/security.md` — threat model, CSP/headers, rate limits, logging, service-worker caching boundaries, runbook.
- `docs/design.md` — design direction, tokens, iconography and logos.
- `docs/skills.md` — skills and non-negotiable rules.
- `docs/upstream-api.md` — verified Reklama5 endpoints, production findings, Gate A capture status.
- `AGENTS.md` — agent guide and repository rules.

## Status & limitations

Implemented (committed, not yet deployed): Milestones A–C, the visual-enrichment/discovery slice, price context, category + brand hubs, and Milestone E hardening code. QA/a11y pass is complete; production deploy is pending an explicit request.

Honest gaps: accounts/writes (W1–W5) are blocked on Gate A protocol capture with a test account — no login, sync, messaging, posting, or credentials collection exists; WebMCP eval cases are written but not run (no LLM provider key); PWA offline is limited to cached static assets/shells plus local-store saved/compare data (illustration/logo SVGs are not precached); CSP still allows `'unsafe-inline'` scripts/styles for Start hydration, JSON-LD, and React inline styles. No cron/background jobs or Web Push alerts in v1.
