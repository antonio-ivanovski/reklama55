# reklama55 — v1 product and implementation spec

## Product

A modern, fast, mobile-first and desktop-first classifieds web app for North Macedonia that uses the Reklama5 mobile API. Working name `reklama55` (brand identity to be confirmed before public launch). Macedonian UI default, English secondary.

### Positioning

- Faster, clearer, and more trustworthy than the legacy site.
- Search-led home, excellent filters, honest promoted labeling, rich ad pages, strong mobile ergonomics, no account required to browse.
- Built for AI agents as a first-class surface: current WebMCP tools in the page, server-rendered pages, structured data, OpenAPI, and a read-only remote MCP companion.

### v1 scope (user decisions)

**In:**

- Hybrid TanStack Start SSR for public pages, SPA-like navigation, client-only saved/account views.
- Live public search, filters, categories, cities, home featured ads, ad details, seller info.
- Smart bilingual search parser (MK/EN, Latin/Cyrillic, aliases, price/category/city intent).
- Saved ads, saved searches, compare (up to 4), collections with notes; local-first, merged into account on login.
- Price context on ad pages from comparable API results.
- PWA: installable, offline shell and offline saved ads.
- **Accounts and writes in v1** through the same-origin account BFF (Gate A protocol verified with test accounts): login, register, forgot password (emails a generated new password), logout, favorites, saved searches, messages, my ads, create/edit/delete ad with photo upload, profile basics and password change.
- WebMCP tools + `/agent` playground + OpenAPI + `llms.txt` + read-only `/mcp`.

**Out / deferred:**

- **Worker Cron Triggers and other background jobs.** Lazy caching replaces taxonomy refresh jobs. Scheduled price snapshots and background saved-search alert checks do not run in v1.
- **Web Push alerts** (depended on scheduled jobs) are deferred to v2. Saved searches are in v1; no push notifications or background new-listing alerts.
- Payments/premium promotion, social OAuth login, native apps, full-catalog search index, map search, real-time chat, Playwright/browser E2E/visual regression suites.
- Account deletion can link to the official site or be added after core writes are stable.

### Testing strategy (user decision)

- Minimal: happy paths and regressions that protect real behavior; no exhaustive matrices.
- `bun test` + React Testing Library + `happy-dom` for components/hooks; pure unit tests for parsers/normalizers; fixture tests for upstream contracts.
- No Playwright, no browser E2E runner, no visual snapshots, no test pyramid theatre.
- Live API checks are allowed manually or via small scripts, not CI.

## UX and screens

Routes are locale-prefixed: `/{locale}` where locale is `mk` (default) or `en`; `/` redirects to `/mk`.

- Home: bold display headline, search strip with category + city segments and logo-aware typeahead suggestions (categories, brands, cities), compact poster-like category tiles with custom ink+tone illustrations (5-column desktop grid, all 15 curated categories) plus an expander for the remaining top-level categories, client-only recent searches / recently viewed section, promoted/featured strip (labeled), recently added listings, live ad count.
- Search: URL-driven state (`q`, `cat`, `city`, `priceFrom`, `priceTo`, dynamic `f*` property filters, `sort`, `view`, `page`); 45 results/page; **rows view is the default** with optional grid toggle; filter rail on desktop, full-height filter sheet on mobile; **BrowseRail** top row replaces sidebar/mobile subcategory chips with sibling/child category tiles (custom visuals) and schema-driven hero quick filters (cars: body silhouettes, brand logo chip row with inline row search, fuel chips; real estate: type/condition; phones/computers/TV/cameras: brand logo rows + key spec chips; fashion: type + colour swatches; bicycles; jobs); category cascade (up to 4 levels) + dependent property filters remain in the picker/rail; promoted ads separated into a labeled strip; organic results paginated; price ascending option; zero-result recovery links (clear price/city/category/query).
- Listing rows and grid cards: gallery with low-res first and lazy full-res upgrade plus inline carousel/lightbox; **identity line + value-aware spec tiles** (brand logo, body silhouette, fuel/transmission/condition glyphs, swatches, floor stacks, tallies, instrument frames, `+N` visual passport) and a description excerpt; price-per-m² for property listings, distinct status stamps and negotiable/discount price tags; search SSR preloads the first 6, and every visible card (rows, search grid, home/hub/related cards) lazily enriches in bounded batches via a shared visibility batcher.
- Ad detail: gallery, price + discount + price-per-m², title, location, date, consolidated `Карактеристики` visual spec tiles using the same renderers as cards, sanitized description, seller card with reveal contact, share, save, compare, source link, similar ads, price context (comparable median/range/sample size/caveat), video badge, source-report link.
- Category and brand hubs: SEO landing pages built from taxonomy (`/{locale}/c/{categorySlug}` for the 15 curated categories) and curated brand seeds (`/{locale}/b/{brandSlug}`, 74 brands across cars/phones/laptops/tablets/TVs/cameras) with brand logo, model chips (cars), listings grid, JSON-LD and sitemap entries; city variants later.
- Ad detail: gallery, price + discount + price-per-m², title, location, date, specs, sanitized description, seller card with reveal contact, share, save, compare, source link, similar ads, price context (comparable median/range/sample size/caveat), video badge, source-report link.
- Compare, Saved (Ads / Searches / Collections), Account (messages, my ads, profile, login/register/reset), Post ad wizard.
- Display & local preferences: €/MKD display toggle in header/mobile menu (local-first preference; display-only conversion at pegged 61.5 MKD/EUR, converted prices prefixed `≈`); recently viewed ads (last 12) and recent searches (last 10) stored locally with clear actions.
- Agent playground at `/agent`.

Design direction lives in `docs/design.md`.

## Architecture

- **Bun 1.4** package manager; React 19; **TanStack Start** + TanStack Router + TanStack Query; Vite 8.
- **Cloudflare Workers** via `@cloudflare/vite-plugin` + Wrangler; `compatibility_date` 2026-12-15; Workers Logs + Traces enabled.
- Tailwind CSS v4 with custom design tokens; self-hosted Unbounded + Onest fonts; custom UI primitives (cva/clsx/tailwind-merge) and accessible primitives as needed.
- Zod 4 schemas as boundary and contract source; Hono for `/api/v1`; OpenAPI 3.1 generated from schemas; read-only `/mcp`.
- **Type checking:** `tsrs` (`tsrs --noEmit --fast`) primary; official `typescript` 7.x as parity check `typecheck:official`. Oxlint type-aware run uses `tsrs-lint` via `--type-aware --type-check`.
- **Lint/format:** Oxlint + Oxfmt (`sortImports`, `sortTailwindcss`).
- **Storage:** Cache API/KV for public caching when added; D1 for sessions/account-only app state once write protocol is verified. No cron.
- **Production upstream transport:** Cloudflare Worker egress `fetch()` is challenged by Reklama5; a single `lite` Cloudflare Container runs an allowlisted Python HTTP/1.1 proxy (`containers/upstream-proxy`) behind a Durable Object (`REKLAMA5_PROXY`). Local dev uses direct fetch via `.dev.vars` (`UPSTREAM_TRANSPORT=direct`); production uses `UPSTREAM_TRANSPORT=proxy`.
- Server entry: custom Worker entry will route `/api/*`, `/mcp`, `/openapi.json`, `/llms.txt` to Hono and everything else to the Start handler.

### Layers

```
src/routes        TanStack file routes (UI)
src/components    design-system + feature UI
src/features      search, saved, compare, account, agent UI logic
src/lib           shared pure code: domain types, schemas, format, i18n, query parser, URLs
src/server        server-only code (upstream client/normalizers, services, API, auth, agent tools)
```

- Client code must never import `src/server/*`. Server-only modules use `.server.ts` where helpful.
- All upstream access goes through `src/server/upstream`; UI and agent tools call shared domain services.
- No full-catalog index. Better search = deterministic parser + upstream filters + smart presentation + caching.

## Search

- Upstream maps: `q`, `cat`, `city`, `page` (45/page), `priceFrom`, `priceTo`, `SortByPrice=1`, `f<id>=<v>`, `f<id>_from/to`.
- Deterministic parser handles: MK/EN price phrases (`pod 10000 evra`, `under €10,000`, `300-500 evra`, `do 30000 denari`), ranges, city/category aliases, VW→Volkswagen and similar brand aliases, Cyrillic/Latin; ambiguous numbers stay in `q`.
- Parsed criteria are displayed as removable chips and applied explicitly into URL state.
- **Full dynamic filters** for every category: schema loaded from `GetSearchProperties?catId=` (cached, including empty schemas), range pairs combined, placeholder options removed, select vs searchable combobox chosen by option count (≤12 options → wrapped chips, 13+ → searchable combobox), and option parent values turned into dependent filters (brand → model). Controls grouped primary / more; draft + Apply on desktop, bottom sheet with draft + Apply on mobile; no invented facet counts. Categories without filters show core filters + child drill-down hint.
- **Category cascade:** 4-level taxonomy (26/356/863/195 = 1,440 live nodes, 2026-12-16). Searchable category picker + breadcrumb + `BrowseRail` top row of sibling/child category tiles with custom illustrations; hero quick filters surface schema controls as silhouette/logo/swatch/chip rows with a leading “Сите/All” chip, with brand rows adding an inline heading search that filters the chips in place. Selecting/changing category applies immediately, clears all property filters and loads the new schema. Parent categories with empty schemas (e.g. Real estate) rely on child drill-down; do not merge unrelated child schemas.
- Promoted ads flagged by API are shown in a labeled promoted strip; organic results keep upstream order; price ascending (`SortByPrice=1`) is supported.
- **Rows default:** single-column listing rows with gallery, identity line + visual spec tiles, description excerpt, price/actions rail on desktop and stacked card on mobile; optional grid toggle (`view=grid`) persisted in URL/localStorage. Search rows/cards carry image sets (small/big) and render low-res images immediately, lazily upgrading to full-res. Specs are value-aware (`src/lib/spec-visuals.ts`): brand logo, body silhouette, fuel/gearbox/condition glyphs, swatches, floor stacks, tallies and instrument frames, with a `+N` visual passport; ad detail (`SpecGrid`) and compare reuse the same descriptors. Descriptions/full specs come from `GetAdById`: first 6 rows are enriched during SSR on search; remaining visible rows/cards and cards on home/hub/related pages enrich lazily via `getRowEnrichments` batches (≤6–8 ids, cached detail, partial failure tolerated).
- Price context uses comparable searches (tiered: brand+model → brand → category for fixed EUR listings) sampled through price-sorted pages, cached; disclose comparable fields, sample size, and estimate caveat.
- Detailed filter/row design and task breakdown: `docs/plan.md`.

## Visual system and assets

- App chrome uses `lucide-react` (no emoji); content iconography uses one self-hosted custom ink+tone SVG family. Every category resolves through `CategoryVisual`/`CategoryVisualTile` + `getCategoryIllustrationSlug` (`public/illustrations/categories/`, `src/lib/category-visuals.ts`, generated `src/lib/category-icon-map.ts`): 382 unique level-1/2 glyphs (one SVG each) and a same-family mapping for all 1,440 live taxonomy nodes (no Lucide fallback; unknown IDs use family keyword rules or `other.svg`). Filter, spec and hero-option subjects use `SubjectVisual` (`public/illustrations/subjects/`, **99 glyphs**, `src/lib/subject-icons.ts`), including the 28 value-aware vehicle/property/electronics/style/jobs/extras subjects; `FilterIcon`/`FilterIconTile`, `SpecTiles`/`SpecGrid`/compare, `ListingRow`/`AdCard` and `BrowseRail` option rows render them. Brand marks use `BrandLogo` with self-hosted monochrome Simple Icons SVGs (`public/logos/brands/`, `src/lib/brand-logos.ts`, CC0 + `THIRD_PARTY_NOTICES.md`) and monogram fallback. Car body chips use the 9 redesigned ink silhouettes in `public/illustrations/body-types/`. All custom SVGs are validated by `test/visual-assets.test.ts`.
- See `docs/design.md` for art direction and asset constraints.

## Accounts, writes, security

- Gate A (verified 2026-12-16): auth/write protocol captured from the Android app with mitmproxy and confirmed live; documented in `docs/upstream-api.md`. Credentials/passwords are never stored locally; only official links are offered for deletion, premium/payments and social OAuth.
- BFF session model: browser ↔ Worker only at same-origin `/api/v1/account/*` (not in public OpenAPI/MCP, no wildcard CORS, `Cache-Control: no-store`). Upstream token encrypted at rest with AES-GCM in D1 `sessions` keyed by the SHA-256 hash of a random session id (`SESSION_ENCRYPTION_KEY` optional; otherwise derived from server-only `UPSTREAM_PROXY_TOKEN`). Cookie `__Host-r5_session` with `HttpOnly; Secure; SameSite=Lax; Path=/`, 7-day expiry with sliding renewal. Every mutation requires same-origin `Origin` and `x-r5-csrf: 1`; `AUTH_RATE_LIMITER` scopes (`login`, `register`, `password`, `write`) fail closed on limiter errors; public GET limiter uses the `account` bucket. No tokens/passwords in logs or HTML; upstream 401 clears session/cookie.
- Write tiers implemented: W1 identity (login/register/forgot-password generated-password email/resend-verification/logout/me); W2 favorites + saved searches two-way sync with local merge, canonical dedupe and optimistic rollback; W3 messaging (inbox received/posted, unread counts, thread, reply, mark read, delete); W4 my ads list/stats, dynamic category-driven post/edit form from `GetPlaceAdForm?catId=`, photo upload (JPEG/PNG/WebP ≤6 MB magic-byte checks, main photo/reorder/remove), local draft autosave/restore, preview + explicit publish confirmation, double-submit guard, delete confirm; W5 profile edit + password change. Verified upstream limits: `AddUpdateAd` ignores title edits (edit UI locks title), empty optional profile fields do not clear existing values, and tiny/invalid images are rejected by upload.
- Container proxy allowlist is limited to GET/POST `https://reklama5.mk/apiWeb/...` plus POST only to exact `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (10 MB body cap, 20 s timeout, no redirects); direct mode enforces the same allowlist.
- User content is untrusted: sanitize descriptions, strip HTML from titles/subtitles, allowlist image/video/attachment hosts, no raw HTML injection.

## Agent layer (WebMCP)

Follows `.agents/skills/build-webmcp-tools` and the December 2026 spec:

- React: `useWebMCP` from `use-webmcp-tool`; feature-detect `document.modelContext`; no reliance on removed `navigator.modelContext`.
- Tools update visible UI using shared services. Budgets: names ≤30 chars, parameter descriptions ≤150, tool description ≤500, output ≤1,500 chars paginated.
- Annotations only when true; UGC outputs use `untrustedContentHint: true`; navigation tools omit `readOnlyHint`; irreversible actions require `consequentialHint` plus UI confirmation.
- Structured `{ error, code, retryable }` for native tool failures. Await UI state before returning. `waitForToolsUntil` when registration is async.
- v1 tools (9 page-scoped, implemented): `search_ads`, `open_ad`, `get_filter_options`, `compare_ads`, `get_current_ad`, `reveal_seller_contact`, `toggle_saved_ad`, `list_saved_ads`, `run_saved_search`. Account reads and `initiate_*` write tools are not registered; accounts/writes live in the same-origin BFF and never in WebMCP/MCP/OpenAPI.
- Public agent surfaces: SSR HTML, JSON-LD, `/llms.txt`, `/api/openapi.json`, read-only `/mcp`, `/agent` playground using real `getTools`/`executeTool` when supported. Account tools are never exposed cross-origin.

## Caching and performance

- Cache categories, cities, filter schemas, homepage, search and ad detail with modest TTLs; coalesce duplicate in-flight requests; no cache for authenticated routes; cap upstream calls per request.
- Performance targets: p75 mobile LCP < 2.5s, INP < 200ms, CLS < 0.1; initial route JS budget ~200 KB gzip; lazy images; font subsets; canonical/hreflang metadata.
- Accessibility floor: WCAG 2.2 AA, keyboard operation, visible focus, labels, reduced motion, no horizontal overflow at 320px.

## Delivery order

1. **Foundation:** scaffold, tooling, docs, skills, upstream adapter spike, design tokens, app shell.
2. **Public browse:** home, search + filters, ad detail, taxonomy hubs, price context.
3. **Local-first:** saved, compare, collections, PWA/offline, drafts.
4. **Agent layer:** WebMCP tools, JSON-LD, OpenAPI, `/llms.txt`, `/mcp`, `/agent`.
5. **Accounts and writes:** protocol capture gate, BFF auth, sync, messaging, my ads/post wizard, profile.
6. **Hardening:** accessibility/UI guideline review, perf/security/metadata pass, minimal regression tests, deploy.

## Definition of done per slice

- `bun run check` and related tests pass; app builds and runs on the Cloudflare Vite plugin.
- Works on mobile (≈375px) and desktop (≈1440px); keyboard usable; SSR public content present in HTML.
- No secrets in client bundle or logs; upstream data normalized and untrusted content sanitized.
- Docs/AGENTS.md updated for new architecture, tools, or conventions.

## Implementation status (2026-12-16)

- **Implemented (Milestones A–C):** MK/EN home and search; schema-driven filters with 4-level category cascade and brand → model dependency; rows default view (`view=grid` optional) with low-res → lazy full-res gallery + lightbox, semantic spec pills/grid, SSR first-6 + lazy batch row enrichment; local-first saved ads/notes, collections, saved searches, compare (max 4) with shared/differing highlighting, recent searches, drafts, export/import/clear; PWA manifest/icons/offline shell + service worker (static assets and 200 HTML route shells only; never API/serverFn/cross-origin data); `/agent` playground; 9 page-scoped WebMCP tools; public read-only `/api/v1/*`, OpenAPI 3.1, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only `/mcp`; SEO metadata/canonical/hreflang/JSON-LD on home/search/ad; iconography system; CSP/security headers/rate limits/request IDs/structured error logs.
- **Accounts and writes (Milestone D): implemented (2026-12-16, Gate A met).** Same-origin account BFF on D1 sessions with AES-GCM token encryption, `__Host-r5_session` cookie, CSRF origin/header checks and `AUTH_RATE_LIMITER`; real `/{locale}/account` auth panel + dashboard tabs (My ads, Saved sync, Messages with unread badge, Profile/password) and `/{locale}/post` / `/{locale}/post/$adId` posting wizard (category cascade, live dynamic schema with brand → model dependency, validation, image upload/preview/reorder/main photo, draft autosave, preview/publish confirmation, edit locked-title limitation, delete). Enabled capability flags + official links for deletion/premium. Tested with unit/RTL tests and live test-account API + browser flows; see `docs/upstream-api.md` and `docs/security.md`.
- **Not implemented yet:** WebMCP eval run (cases ready in `docs/webmcp/evals.json`; not run — no LLM provider key configured) and production deploy of the new work (E3; only on explicit request). The earlier foundation slice was deployed previously. Ad-page price context, category hubs (`/{locale}/c/{categorySlug}`) and brand hubs (`/{locale}/b/{brandSlug}`) are implemented. QA/a11y pass (E1) is complete. Account/write operations stay same-origin only (not in public `/api/v1`, OpenAPI, `/mcp` or WebMCP tools).
- **Deferred to v2:** Worker Cron Triggers/background jobs, price snapshots, Web Push/saved-search alerts.
- See `docs/plan.md` for per-task checkboxes/notes, `docs/api.md` for the public API/MCP, and `docs/security.md` for security controls and CSP limitations (`'unsafe-inline'` scripts/styles for Start hydration/JSON-LD/inline styles).
