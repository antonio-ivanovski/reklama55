# reklama55 — product and implementation spec

## Product

An independent, non-commercial experiment exploring a modern, fast, mobile-first and
desktop-first classifieds interface for North Macedonia using listing data from Reklama5.
Macedonian is the default UI language; English is secondary.

### Positioning

- **An experiment, not a product.** The project exists to explore interaction design, search and
  filtering, local-first features, agent surfaces and modern web architecture. It has no ads,
  subscriptions, fees, paid placements, sale of data, or plans to monetize.
- **Independent and grateful.** reklama55 is not affiliated with, sponsored by, or endorsed by
  Reklama5. With sincere thanks to the Reklama5 team for building and maintaining the service and
  API that make this experiment possible. Listings, content and trademarks remain those of
  Reklama5 and their respective owners.
- **Respectful by default.** Data comes from Reklama5's API and links back to the original source.
  The official Reklama5 site remains the place for authoritative listings, account management,
  posting, payments and paid services. There is no full-catalog crawler; requests are cached and
  bounded.
- **Search-led and clear.** A search-led home, strong filters, clearly separated promoted labels,
  rich ad pages, mobile ergonomics, and no account required to browse.
- **Agent-friendly surfaces:** current WebMCP tools in the page, server-rendered pages, structured
  data, OpenAPI, and a read-only remote MCP companion.

### Scope

**In:**

- Hybrid TanStack Start SSR for public pages, SPA-like navigation, client-only saved/account views.
- Live public search, filters, categories, cities, home featured ads, ad details and seller info.
- Smart bilingual search parser (MK/EN, Latin/Cyrillic, aliases, price/category/city intent).
- Saved ads, saved searches, compare (up to 4), collections with notes; local-first, merged into the
  signed-in account on login.
- Price context on ad pages from comparable API results.
- PWA: installable, offline shell and offline saved ads.
- Optional account and posting flows through a same-origin server BFF: login, register, forgot
  password (the service emails a generated new password), logout, favorites, saved searches,
  messages, my ads, create/edit/delete ad with photo upload, profile basics and password change.
- WebMCP tools + `/agent` playground + OpenAPI + `llms.txt` + read-only `/mcp`.

**Out / deferred:**

- **Worker Cron Triggers and other background jobs.** Lazy caching replaces taxonomy refresh jobs.
  Scheduled price snapshots and background saved-search alert checks do not run.
- **Web Push alerts** (which would depend on scheduled jobs). Saved searches exist; there are no
  push notifications or background new-listing alerts.
- Payments/premium promotion, social OAuth login, native apps, full-catalog search index, map
  search, real-time chat, and browser E2E/visual-regression suites.
- Account deletion at Reklama5 links to the official site and is not handled by this experiment.

### Testing strategy

- Minimal: happy paths and regressions that protect real behavior; no exhaustive matrices.
- `bun test` + React Testing Library + `happy-dom` for components/hooks; pure unit tests for
  parsers/normalizers; fixture tests for API contracts.
- No Playwright, no browser E2E runner, no visual snapshots, no test pyramid theatre.
- Live API checks are allowed manually for maintainers, not in CI.

## UX and screens

Routes are locale-prefixed: `/{locale}` where locale is `mk` (default) or `en`; `/` redirects to
`/mk`.

- Home: bold display headline, search strip with category + city segments and logo-aware typeahead
  suggestions (categories, brands, cities), compact poster-like category tiles with custom ink+tone
  illustrations (5-column desktop grid, all 15 curated categories) plus an expander for the
  remaining top-level categories, client-only recent searches / recently viewed section,
  promoted/featured strip (labeled), recently added listings, and live ad count.
- Search: URL-driven state (`q`, `cat`, `city`, `priceFrom`, `priceTo`, dynamic `f*` property
  filters, `sort`, `view`, `page`); 45 results/page; **rows view is the default** with optional grid
  toggle; filter rail on desktop, full-height filter sheet on mobile; **BrowseRail** top row
  replaces sidebar/mobile subcategory chips with sibling/child category tiles (custom visuals) and
  schema-driven hero quick filters (cars: body silhouettes, brand logo chip row with inline row
  search, fuel chips; real estate: type/condition; phones/computers/TV/cameras: brand logo rows +
  key spec chips; fashion: type + colour swatches; bicycles; jobs); category cascade (up to 4
  levels) + dependent property filters remain in the picker/rail; promoted ads separated into a
  labeled strip; organic results paginated; price ascending option; zero-result recovery links
  (clear price/city/category/query).
- Listing rows: progressive gallery (low-res first, lazy full-res upgrade, inline carousel/lightbox)
  with visual spec tiles, identity lines and a description excerpt; price-per-m² for property
  listings, negotiable cues and a “New today” cue where data supports it; status stamps use distinct
  silhouettes; first 6 rows enriched during SSR, remaining visible cards enriched lazily via a
  shared visibility-driven provider.
- Category and brand hubs: landing pages built from the taxonomy (`/{locale}/c/{categorySlug}` for
  the curated categories) and curated brand seeds (`/{locale}/b/{brandSlug}`) with brand logo, model
  chips for cars, listing grid, JSON-LD and sitemap entries.
- Ad detail: gallery, price + discount + price-per-m², title, location, date, visual spec grid,
  sanitized description, seller card with reveal contact, share, save, compare, source link,
  similar ads, price context (comparable median/range/sample size/caveat), video badge, source-report
  link and a safety note.
- Compare, Saved (Ads / Searches / Collections), Account (messages, my ads, profile,
  login/register/reset), Post ad wizard.
- Display & local preferences: €/MKD display toggle in header/mobile menu (local-first preference;
  display-only conversion at pegged 61.5 MKD/EUR, converted prices prefixed `≈`); recently viewed
  ads (last 12) and recent searches (last 10) stored locally with clear actions.
- Agent playground at `/agent`.

Design direction lives in `docs/design.md`. Public positioning copy appears in the footer, API
metadata, discovery files and the README/NOTICE.

## Architecture

- **Bun** package manager; React 19; **TanStack Start** + TanStack Router + TanStack Query; Vite.
- **Cloudflare Workers** via `@cloudflare/vite-plugin` + Wrangler; Workers Logs + Traces enabled.
- Tailwind CSS v4 with custom design tokens; self-hosted Unbounded + Onest fonts; custom UI
  primitives (cva/clsx/tailwind-merge) and accessible primitives as needed.
- Zod 4 schemas as boundary and contract source; Hono for `/api/v1`; OpenAPI 3.1 generated from
  schemas; read-only `/mcp`.
- **Type checking:** `tsrs` (`tsrs --noEmit --fast`) primary; official TypeScript as parity check
  `typecheck:official`. Oxlint type-aware via `tsrs-lint`; Oxfmt for formatting.
- **Storage:** Cache API and D1 for sessions/account-only app state. D1 database ids and deployment
  site URLs are configured per deployment, not committed.
- **Upstream transport:** all Reklama5 calls go through `src/server/upstream`. Local development
  uses direct fetch via an ignored `.dev.vars` (`UPSTREAM_TRANSPORT=direct`). Deployments can set
  `UPSTREAM_TRANSPORT=proxy` to use an allowlisted Python HTTP/1.1 proxy in a Cloudflare Container
  behind the `REKLAMA5_PROXY` Durable Object binding. Both transports enforce bounded bodies and
  timeouts, no redirects and a narrow URL/method allowlist.
- Server entry: custom Worker entry routes `/api/*`, `/mcp`, `/openapi.json`, `/llms.txt` and
  discovery files to Hono and everything else to the Start handler.

### Layers

```
src/routes        TanStack file routes (UI)
src/components    design-system + feature UI
src/features      search, saved, compare, account, agent UI logic
src/lib           shared pure code: domain types, schemas, format, i18n, query parser, URLs
src/server        server-only code (API client/normalizers, services, API, auth, agent tools)
```

- Client code must never import `src/server/*`. Server-only modules use `.server.ts` where helpful.
- All Reklama5 access goes through `src/server/upstream`; UI and agent tools call shared domain
  services.
- No full-catalog index. Better search = deterministic parser + category filters + smart
  presentation + caching.

## Search

- API maps: `q`, `cat`, `city`, `page` (45/page), `priceFrom`, `priceTo`, `SortByPrice=1`,
  `f<id>=<v>`, `f<id>_from/to`.
- Deterministic parser handles: MK/EN price phrases (`pod 10000 evra`, `under €10,000`,
  `300-500 evra`, `do 30000 denari`), ranges, city/category aliases, VW→Volkswagen and similar brand
  aliases, Cyrillic/Latin; ambiguous numbers stay in `q`.
- Parsed criteria are displayed as removable chips and applied explicitly into URL state.
- **Dynamic filters** for every category: schema loaded from `GetSearchProperties?catId=` (cached,
  including empty schemas), range pairs combined, placeholder options removed, chips for short option
  sets and searchable comboboxes for longer lists, and option parent values turned into dependent
  filters (brand → model). Controls grouped primary / more; draft + Apply on desktop, bottom sheet
  with draft + Apply on mobile; no invented facet counts. Categories without filters show core
  filters + child drill-down hint.
- **Category cascade:** 4-level taxonomy (observed 26/356/863/195 = 1,440 live nodes in the
  2026-12-16 snapshot). Searchable category picker + breadcrumb + `BrowseRail` top row of
  sibling/child category tiles with custom illustrations; hero quick filters surface schema controls
  as silhouette/logo/swatch/chip rows with a leading “Сите/All” chip, with brand rows adding an
  inline heading search that filters chips in place. Selecting/changing category applies immediately,
  clears all property filters and loads the new schema. Parent categories with empty schemas rely on
  child drill-down; do not merge unrelated child schemas.
- Promoted ads flagged by the API are shown in a labeled promoted strip; organic results keep source
  order; price ascending (`SortByPrice=1`) is supported.
- **Rows default:** listing rows/cards with gallery, visual spec tiles, identity line, description
  excerpt, price/actions; optional grid toggle persisted in URL/localStorage. Rows render low-res
  images immediately and lazily upgrade visible primaries to full-res; other slides/lightbox load big
  images on demand. Descriptions/full specs come from `GetAdById`: first rows enriched during SSR,
  remaining visible cards lazily via `RowEnrichmentProvider` batches with bounded concurrency,
  cached detail and partial-failure tolerance.
- Price context uses comparable searches (tiered: brand+model → brand → category for fixed EUR
  listings) sampled through price-sorted pages, cached; discloses comparable fields, sample size,
  and an estimate caveat.
- Detailed filter/row design and task notes: `docs/plan.md`.

## Visual system and assets

- App chrome uses `lucide-react` (no emoji); content iconography uses one self-hosted custom
  ink+tone SVG family. Every category resolves through `CategoryVisual`/`CategoryVisualTile` +
  `getCategoryIllustrationSlug` (`public/illustrations/categories/`, `src/lib/category-visuals.ts`,
  generated `src/lib/category-icon-map.ts`): 382 unique level-1/2 glyphs and a same-family mapping
  for all observed taxonomy nodes (unknown IDs use family keyword rules or `other.svg`). Filter,
  spec and hero-option subjects use `SubjectVisual` (`public/illustrations/subjects/`, 99 glyphs,
  `src/lib/subject-icons.ts`); `FilterIcon`/`FilterIconTile`, `SpecTiles`/`SpecGrid`/compare and
  `BrowseRail` option rows render them. Brand marks use `BrandLogo` with self-hosted monochrome
  Simple Icons SVGs (`public/logos/brands/`, `src/lib/brand-logos.ts`, CC0 +
  `THIRD_PARTY_NOTICES.md`) and monogram fallback. Car body chips use the 9 redesigned ink
  silhouettes in `public/illustrations/body-types/`. All custom SVGs are validated by
  `test/visual-assets.test.ts`.
- See `docs/design.md` for art direction and asset constraints.

## Accounts, writes, security

- Optional account features use a same-origin server BFF at `/api/v1/account/*` (not in public
  OpenAPI/MCP, no wildcard CORS, `Cache-Control: no-store`). The browser never holds the Reklama5
  session token; sign-in is exchanged server-side and the token is encrypted at rest with AES-GCM in
  D1 `sessions`, keyed by the SHA-256 hash of a random session id (`SESSION_ENCRYPTION_KEY`
  optional; otherwise derived from server-only `UPSTREAM_PROXY_TOKEN`). Cookie
  `__Host-r5_session` uses `HttpOnly; Secure; SameSite=Lax; Path=/` with a 7-day sliding expiry.
  Mutations require same-origin `Origin` and `x-r5-csrf: 1`; `AUTH_RATE_LIMITER` scopes (`login`,
  `register`, `password`, `write`) fail closed on limiter errors; public GET limiter uses the
  `account` bucket. Passwords are forwarded once and never stored, logged or included in HTML.
- Write tiers: W1 identity (login/register/forgot-password generated-password email/
  resend-verification/logout/me); W2 favorites + saved searches sync with local merge, canonical
  dedupe and optimistic rollback; W3 messaging (inbox received/posted, unread counts, thread,
  reply, mark read, delete); W4 my ads list/stats, dynamic category-driven post/edit form from
  `GetPlaceAdForm?catId=`, photo upload (JPEG/PNG/WebP ≤6 MB magic-byte checks, main photo/reorder/
  remove), local draft autosave/restore, preview + explicit publish confirmation, double-submit
  guard, delete confirm; W5 profile edit + password change. Account deletion, premium features,
  payments and social OAuth remain on the official Reklama5 site.
- Container proxy allowlist is limited to GET/POST `https://reklama5.mk/apiWeb/...` plus POST only
  to exact `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (bounded body/timeout, no redirects);
  direct mode enforces the same allowlist.
- Third-party listing/account content is never trusted as HTML or instructions: sanitize
  descriptions, strip HTML from titles/subtitles and messages, allowlist image/video/attachment
  hosts, no raw HTML injection, and treat agent-visible text as data.
- See `docs/security.md` for controls, CSP notes and responsible disclosure.

## Agent layer (WebMCP)

Follows `.agents/skills/build-webmcp-tools` and the December 2026 spec:

- React: `useWebMCP` from `use-webmcp-tool`; feature-detect `document.modelContext`; no reliance on
  removed `navigator.modelContext`.
- Tools update visible UI using shared services. Budgets: names ≤30 chars, parameter descriptions
  ≤150, tool description ≤500, output ≤1,500 chars paginated.
- Annotations only when true; third-party content outputs use `untrustedContentHint: true`;
  navigation tools omit `readOnlyHint`; irreversible actions require `consequentialHint` plus UI
  confirmation.
- Structured `{ error, code, retryable }` for native tool failures. Await UI state before returning.
  `waitForToolsUntil` when registration is async.
- Page-scoped tools: `search_ads`, `open_ad`, `get_filter_options`, `compare_ads`,
  `get_current_ad`, `reveal_seller_contact`, `toggle_saved_ad`, `list_saved_ads`,
  `run_saved_search`. Account reads and `initiate_*` write tools are not registered; accounts/writes
  live in the same-origin BFF and never in WebMCP/MCP/OpenAPI.
- Public agent surfaces: SSR HTML, JSON-LD, `/llms.txt`, `/api/openapi.json`, read-only `/mcp`,
  `/agent` playground using real `getTools`/`executeTool` when supported. Account tools are never
  exposed cross-origin.

## Caching and performance

- Cache categories, cities, filter schemas, homepage, search and ad detail with modest TTLs;
  coalesce duplicate in-flight requests; no cache for authenticated routes; cap upstream calls per
  request.
- Performance targets: p75 mobile LCP < 2.5s, INP < 200ms, CLS < 0.1; initial route JS budget ~200 KB
  gzip; lazy images; font subsets; canonical/hreflang metadata.
- Accessibility floor: WCAG 2.2 AA, keyboard operation, visible focus, labels, reduced motion, no
  horizontal overflow at 320px.

## Delivery order

1. **Foundation:** scaffold, tooling, docs, design tokens, browsing shell.
2. **Public browse:** home, search + filters, ad detail, taxonomy hubs, price context.
3. **Local-first:** saved, compare, collections, PWA/offline, drafts.
4. **Agent layer:** WebMCP tools, JSON-LD, OpenAPI, `/llms.txt`, `/mcp`, `/agent`.
5. **Accounts and writes:** server BFF auth, sync, messaging, my ads/post wizard, profile.
6. **Hardening:** accessibility/UI guideline review, perf/security/metadata pass, minimal regression
   tests.

## Definition of done per slice

- `bun run check` and related tests pass; app builds and runs on the Cloudflare Vite plugin.
- Works on mobile (≈375px) and desktop (≈1440px); keyboard usable; SSR public content present in HTML.
- No secrets in client bundle or logs; third-party data normalized and treated as untrusted content.
- Docs/AGENTS.md updated for new architecture, tools, or conventions.

## Implementation status

- **Implemented:** MK/EN home and search; schema-driven filters with 4-level category cascade and
  brand → model dependency; rows default view (`view=grid` optional) with progressive gallery +
  lightbox, visual spec tiles/grid and identity lines, SSR-first + lazy card enrichment; local-first
  saved ads/notes, collections, saved searches, compare (max 4) with shared/differing highlighting,
  recent searches, drafts, export/import/clear; PWA manifest/icons/offline shell + service worker
  (static assets and 200 HTML route shells only; never API/serverFn/cross-origin data); `/agent`
  playground; page-scoped WebMCP tools; public read-only `/api/v1/*`, OpenAPI 3.1, `/llms.txt`,
  `/robots.txt`, `/sitemap.xml`, read-only `/mcp`; SEO metadata/canonical/hreflang/JSON-LD on
  home/search/ad; custom iconography; CSP/security headers/rate limits/request IDs/structured error
  logs.
- **Visual exploration:** custom category illustrations covering the observed taxonomy, 99 subject
  glyphs, 9 car body silhouettes, 83 monochrome Simple Icons brand marks, compact home tiles + all-
  categories grid, BrowseRail, hero quick filters, listing facts/cues, price context, category and
  brand hubs, search suggestions + zero-result recovery, recently viewed/searches, €/MKD toggle.
- **Accounts and writes:** same-origin account BFF on D1 sessions with AES-GCM token encryption,
  `__Host-r5_session` cookie, CSRF origin/header checks and `AUTH_RATE_LIMITER`; real
  `/{locale}/account` auth panel + dashboard tabs (My ads, Saved sync, Messages with unread badge,
  Profile/password) and `/{locale}/post` / `/{locale}/post/$adId` posting wizard (category cascade,
  live dynamic schema with brand → model dependency, validation, image upload/preview/reorder/main
  photo, draft autosave, preview/publish confirmation, edit locked-title limitation, delete).
  Official links remain for account deletion and premium/payment features. Tested with unit/RTL
  tests and manual API + browser checks; see `docs/security.md` and `docs/upstream-api.md`.
- **Not run in CI:** WebMCP evaluation cases in `docs/webmcp/evals.json` require an external
  evaluation setup. There is no production hosting guarantee for this experiment.
- **Deferred:** Worker Cron Triggers/background jobs, price snapshots, Web Push/saved-search alerts.
- See `docs/plan.md` for engineering notes, `docs/api.md` for the public API/MCP, and
  `docs/security.md` for security controls and CSP limitations (`'unsafe-inline'` scripts/styles for
  Start hydration/JSON-LD/inline styles).
