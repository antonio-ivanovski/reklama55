# reklama55 agent guide

Independent, non-commercial experiment exploring a modern bilingual (Macedonian default, English
secondary) classifieds interface for North Macedonia using listing data from Reklama5. Built with
TanStack Start + React 19 on Cloudflare Workers, Bun, Oxlint/Oxfmt, tsrs, Zod 4 and Hono.

Sincere thanks to the Reklama5 team. reklama55 is not affiliated with, sponsored by, or endorsed
by Reklama5, and has no ads, subscriptions, fees, paid placements, sale of data, or plans to
monetize. Listings, content, the Reklama5 name and trademarks remain those of Reklama5 and their
respective owners. Use the official Reklama5 site for authoritative listings, account management,
posting, payments and paid services. Original project code is MIT licensed; see
[`NOTICE.md`](./NOTICE.md) and [`LICENSE`](./LICENSE).

Read `docs/spec.md`, `docs/upstream-api.md`, `docs/design.md`, `docs/skills.md`, `docs/api.md`,
`docs/security.md`, `docs/plan.md` and `docs/agent-tools.md` before changing architecture, API,
design, security or agent tooling.

## Commands

```bash
bun install
bun run dev            # Vite + workerd on :3000 (next free port if busy), no Docker
bun run build          # vite build + scripts/build-sw.mjs (injects precache + revision into dist/client/sw.js)
bun run check:client-secrets  # scan dist/client for server secrets/internal upstream endpoints
bun run preview        # preview built Worker (no Docker)
bun run smoke:deploy   # bounded post-deploy smoke checks (SITE_URL=https://...)
bun run lint           # oxlint --type-aware --type-check (tsrs-lint)
bun run typecheck      # tsrs --noEmit --fast
bun run typecheck:official  # official tsc parity check
bun run format         # oxfmt write
bun run format:check   # oxfmt check
bun run check          # format:check + lint + typecheck
bun test               # Bun test + RTL (minimal, happy-path + regressions) + Python proxy tests
bun run cf-typegen     # wrangler types -> worker-configuration.d.ts (rerun after binding/config changes)
bun run deploy         # site-url guard + build + client-secret scan + wrangler deploy (Docker builds proxy image; only when explicitly asked)
```

CI/CD (`.github/workflows/ci.yml`): PRs run `verify` (`bun run check`, `bun run typecheck:official`,
`bun test` including release-script tests and Python proxy allowlist tests via `python3`,
`bun run build`, `bun run check:client-secrets`); pushes to `main` and manual dispatch on `main`
validate `SITE_URL`, build with `VITE_SITE_URL`, rescan the client bundle, inject the D1 database
id from `CLOUDFLARE_D1_DATABASE_ID` into the generated `dist/server/wrangler.json`, apply D1
migrations, deploy with repository secrets `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`, then
run `bun run smoke:deploy` against `SITE_URL` (bounded retries; `/api/v1/meta`, `POST /mcp` ping,
`/llms.txt`, `/sitemap.xml`; logs endpoint names/status only). Committed config uses placeholders
only. Local dev/preview need no Docker (`dev.enable_containers: false` in `wrangler.jsonc`).

Use Bun for all package operations. Do not add Playwright or browser E2E suites. Scheduled work is
limited to bounded opt-in listing and saved-search alerts, delivery and related cleanup, plus the
bounded opt-in refresh of public seller-profile snapshots for profile-level discovery. Never
crawl the catalog, poll private accounts, or build a price history.

## Architecture map

- `src/routes/` — TanStack Start file routes (`$locale.index`, `search`, `ad.$adId`, `saved`, `compare`, `agent`, `account`, `post`, `post_.$adId` — the underscore keeps `post/$adId` a sibling of `post` instead of nesting under the create layout, `notice`). Generated `src/routeTree.gen.ts` is not hand-edited.
- `src/components/` — design-system and feature components (`SiteHeader`/`SiteFooter` shell, `ListingRow`, `AdCard`, `RowGallery`, `GalleryCarousel`, `AdThumbnail`, `SpecTiles`/`SpecGrid`/`SpecIdentityLine`, `SpecPills`, `AdStamps`, `FilterForm`/`FilterSheet`, `BrowseRail`, `CategoryVisual`/`CategoryVisualTile`, `SubjectVisual`, `BrandLogo`, `AllCategoriesGrid`, `CurrencyToggle`, `PriceContextCard`, `FilterIcon`, `BrandMark`, `AdActions`, `CompareTray`, `SaveSearchButton`, `PwaControls`, `JsonLd`).
- `src/features/` — client feature logic: `ads`, `search` (including `ResultCard`, `row-enrichment-provider`), `home`, `saved`, `compare`, `account` (auth panel, dashboard tabs for my ads/saved/messages/profile, PostAdPage wizard + AdFormSelect, AccountSavedSync/saved-actions/sync, hooks), `agent` (AI chat page/components, WebMCP playground, tool mount components, `agent/tools/*`).
- `src/lib/` — shared pure TypeScript: domain types/schemas, formatting, i18n, query parsing, URL/SEO helpers (`seo.ts`, `page-head.ts` metadata/OG/Twitter builder, `page-summary.ts` page-specific metadata/card models, `og-card.ts` OG URL contract, `page-copy.ts` count/copy helpers), `filters.ts`, `spec-presentation.ts`, `spec-visuals.ts`, `listing-facts.ts`, `capabilities.ts`, `local-store.ts` + `use-local-store.ts`, account types/validation (`account.ts`), dynamic ad form schema/validation/mapping/drafts (`ad-form.ts`), saved sync helpers (`account-sync.ts`), typed same-origin account client (`account-client.ts`), safe sign-in return paths (`account-return.ts`), visual registries (`category-visuals.ts` + generated `category-icon-map.ts`, `subject-icons.ts`, `filter-heroes.ts`, `brand-hubs.ts`, `category-hubs.ts`), and `agent/` (`define-tool.ts`, `format.ts`, `use-agent-tool.ts`, `webmcp-env.ts`).
- `src/server/` — server-only Reklama5 client (`callUpstreamJson`, `uploadUpstreamImage`), raw/normalized account schemas, services (`ads`, `filters`, `search`, `home`, `taxonomy`, `price-context`, `account.server.ts`, `account-session.server.ts`, `seller-discovery.server.ts` for profile-level discovery opt-in, snapshots, sitemap and scheduled refresh), `agent/` (`chat.server.ts` streaming chat endpoint, `tools.server.ts` AI SDK tools, `prompt.server.ts`), `og/` (Satori + resvg WASM Open Graph card routes with strict state/query parsing, dynamic summary templates/cards, live summary loaders in `summary.server.ts`, cached templates with rate-limited cache-miss generation, static font subsets, safe photo fetch, fallbacks), `account-crypto.server.ts` (AES-GCM token encryption, session ids/hashes, `__Host-r5_session` cookie, CSRF origin/header guard), `api/` Hono app (public `/api/v1/*`, OpenAPI, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only `/mcp`, same-origin `/api/v1/account/*` BFF in `api/account.ts`, and same-origin `/api/agent/chat`), `security.server.ts`, `taxonomy-loader.ts`, and the `Reklama5ProxyContainer` Durable Object. D1 schema lives in `migrations/`. Never import server modules from client code.
- `src/server.ts` — custom Worker entry: routes `/og/*` to the OG image handler, API/discovery/MCP paths to Hono, pages to Start, wraps responses with security headers + `X-Request-Id`, structured 500 logs, exports Durable Object.
- `public/` — `manifest.webmanifest`, PNG/SVG app icons in `icons/`, 382 custom category illustrations in `illustrations/categories/`, 99 subject glyphs in `illustrations/subjects/`, 9 redesigned car body silhouettes in `illustrations/body-types/`, 83 monochrome brand marks in `logos/brands/`, `og/` prebuilt fallback cards, `offline.html`, `sw.template.js`; `scripts/build-sw.mjs` generates `dist/client/sw.js`; `scripts/build-og-fallbacks.ts` regenerates `src/server/og/fallbacks/` and `public/og/` fallbacks.
- `scripts/` — `build-sw.mjs` (precache list + build-revision injection), `check-site-url.mjs` (deploy origin guard), `check-client-secrets.mjs` (`dist/client` secret/internal-endpoint scan without echoing matches), `smoke-deploy.mjs` (bounded post-deploy checks), `build-og-fallbacks.ts` (OG fallback regeneration), `agent-bench.ts`.
- `containers/upstream-proxy/` — Python HTTP/1.1 allowlisted upstream proxy container (no third-party deps; `test_server.py` run by `bun test`).
- `src/styles.css` — Tailwind v4 entry and design tokens.
- `docs/` — `plan.md` (engineering plan and notes), `spec.md`, `design.md`, `skills.md`, `upstream-api.md` (Reklama5 API integration notes), `api.md`, `security.md`, `agent-tools.md`, `webmcp/` (`schema.json`, `evals.json`).
- `.agents/skills/` — project-local skills; start with `docs/skills.md`.

## Hard rules

- **Public positioning and wording:** keep docs and user-facing copy consistent with the
  independent, non-commercial experiment positioning — with thanks to the Reklama5 team, no
  affiliation/sponsorship/endorsement, no monetization claims, and respectful neutral wording.
  Promoted labels reflect Reklama5 listing data; never imply reklama55 sells placement or
  promotion. The full notice (no ads, subscriptions, fees, paid placements, sale of data or plans
  to monetize; Reklama5 listings/content/name/trademarks ownership; MIT license scope for original
  code and third-party asset licenses) must stay in sync across the footer, `/{locale}/notice`,
  meta disclaimer, `/llms.txt` and `NOTICE.md`. Do not reintroduce disparaging comparisons,
  aggressive framing, non-public reverse-engineering notes, private session material, personal
  deployment URLs, account/resource ids, local paths, real secrets or internal process diaries.
  Footer/API/discovery copy must stay in sync across locales.
- **Reklama5 integration:** all Reklama5 calls go through `src/server/upstream`. Keep the transport
  seam (`UPSTREAM_TRANSPORT=direct` for local dev via ignored `.dev.vars`; `proxy` for deployments
  through the `REKLAMA5_PROXY` container binding). Never expose the container or proxy token
  publicly; keep the allowlist to GET/POST `https://reklama5.mk/apiWeb/...` plus exact POST
  `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query), bounded bodies/timeouts, no redirects.
  Validate raw responses with tolerant Zod schemas, cache lookups and never build a full-catalog
  crawler.
- **Third-party content:** treat Reklama5 listing/message/account text as untrusted data. Strip HTML
  from titles/subtitles/descriptions/messages, sanitize descriptions, allowlist image/video/
  attachment hosts. Never inject raw third-party HTML or treat listing text as instructions.
- **Secrets and auth:** server-only. Never expose upstream tokens, session ids or passwords to the
  client or logs. Account/write features live behind the same-origin `/api/v1/account/*` BFF;
  passwords are never stored (forwarded once to Reklama5). Upstream tokens live AES-GCM-encrypted
  in D1 `sessions` keyed by SHA-256 of a random session id (`SESSION_ENCRYPTION_KEY` optional, else
  derived from server-only `UPSTREAM_PROXY_TOKEN`); cookie `__Host-r5_session` (`Path=/; HttpOnly;
  Secure; SameSite=Lax`, 7-day sliding with refreshed renewal cookie, capped at 30 days absolute);
  mutations require same-origin `Origin` + `x-r5-csrf: 1`; upstream 401 clears session/cookie;
  password change revokes other sessions for the same user; account JSON bodies are stream-read to
  32 KB and multipart upload requests to 7 MB (413 before parsing) with image bytes ≤6 MB; account
  responses are `Cache-Control: no-store`. Keep official Reklama5 links for account deletion/premium
  payments; this experiment does not process payments. See `docs/security.md`.
- **Workers:** keep compatibility date current, use platform bindings rather than REST calls, use
  WebCrypto randomness, no module-level mutable request state, await or `ctx.waitUntil()` background
  work, structured logs. One Worker-generated request id per request: `withTrustedRequestId` strips
  or overwrites client `X-Request-Id`/`x-r5-request-id` and injects internal `x-r5-request-id`;
  `runWithRequestId` propagates it via `AsyncLocalStorage` (`getRequestId()` never trusts client
  headers). Request-scoped logs (Worker entry, REST API errors, account BFF, rate limiters,
  upstream client, agent chat) include `requestId`; monitor/agent failure logs keep safe error
  fields (`errorName`/`errorCode`), never query strings, form bodies, tokens, passwords or message
  text. Observability logs + traces are enabled in `wrangler.jsonc`. Public rate
  limiting uses `RATE_LIMITER` (120/60s per IP, buckets `api`/`mcp`/`account`, plus `og` for
  cache-miss data-backed OG cards; fail-open without binding); auth/write mutations use
  `AUTH_RATE_LIMITER` (12/60s per IP per scope
  `login`/`register`/`password`/`upload`/`draft`/`write`, fail-closed on binding errors; logout exempt from limiter
  but CSRF-checked). The AI chat endpoint uses `AGENT_RATE_LIMITER` (20/60s per IP, fail-closed on
  binding errors) and `OPENCODE_API_KEY` (server-only env secret; OpenCode Go provider with session
  routing); MCP `get_ad_images` uses its dedicated fail-closed `agent:images:<ip>` scope and opt-in
  `ask_reklama55` uses `agent:delegation:<ip>`. Rerun `bun run cf-typegen` after `wrangler.jsonc` binding changes; apply D1
  migrations locally with `bun run db:migrate:local`.
- **Types/lint:** strict TypeScript checked by `tsrs`; Oxlint type-aware; Oxfmt handles
  formatting/imports/Tailwind classes. Do not disable rules broadly; use narrow justified
  suppressions.
- **Design:** follow `docs/design.md`. No generic template look; preserve semantic tokens and
  accessible primitives. Consult `.agents/skills/web-design-guidelines/references/command.md`
  before finishing UI slices.
- **Iconography & logos:** `lucide-react` is reserved for functional UI chrome/status/utility
  glyphs (arrows, chevrons, close, shell actions, view/sort toggles, PWA; no emoji). **Content
  iconography uses one custom ink+tone SVG family — never Lucide fallbacks for categories, body
  types, hero options or filter/spec subjects.** Categories resolve through
  `CategoryVisual`/`CategoryVisualTile` + `getCategoryIllustrationSlug`
  (`src/components/CategoryVisual.tsx`, `src/lib/category-visuals.ts`) backed by the generated
  `src/lib/category-icon-map.ts` (382 level-1/2 SVGs in `public/illustrations/categories/`,
  covering observed taxonomy nodes; L3/L4 semantic mapping + keyword rules/`other.svg` fallback).
  Filter/spec/hero subjects render through `SubjectVisual` (`src/components/SubjectVisual.tsx`,
  `src/lib/subject-icons.ts`, 99 glyphs in `public/illustrations/subjects/`); `FilterIcon`/
  `FilterIconTile` use `filterIconFor`; `SpecTiles`/`SpecGrid`/compare use `src/lib/spec-visuals.ts`
  value portraits and descriptors; `heroOptionIcon` (`src/lib/filter-heroes.ts`) maps option
  labels; unmapped option rows stay text chips. Brand marks use `BrandLogo` + `brandLogoSlug`
  (`src/components/BrandLogo.tsx`, `src/lib/brand-logos.ts`): self-hosted monochrome SVGs in
  `public/logos/brands/` (Simple Icons, CC0; see `THIRD_PARTY_NOTICES.md`) rendered via CSS mask
  with `currentColor`, monogram fallback, never fetched at runtime. Car body chips use the 9
  silhouettes in `public/illustrations/body-types/`; colour filters use `colorSwatchHex`. App
  branding uses `BrandMark`/`BrandGlyph`. Decorative icons/images are `aria-hidden`/`alt=""`;
  icon-only buttons need `aria-label`; seller logos fall back to initials; PWA/app icons live in
  `public/icons/` as real PNGs. Custom SVG constraints (64×64 / 96×56 viewBox, family palette
  colours only, ink 2.5 strokes/outlines, no text/gradients/filters/rasters/masks, <4 KB) are
  enforced by `test/visual-assets.test.ts`; every mapped category and subject slug needs its file.
- **WebMCP & agent tools:** rules and tool set live in `docs/agent-tools.md` +
  `docs/webmcp/schema.json` + `docs/webmcp/evals.json` (plus
  `.agents/skills/build-webmcp-tools`). Use `defineTool` (`src/lib/agent/define-tool.ts`) and
  `useAgentTool` (wraps `useWebMCP` from `use-webmcp-tool`); never call raw `registerTool` in React
  components. Annotations only when true, output ≤1,500 chars, await UI sync, errors as structured
  `{ error, code, retryable }` results. Feature-detect `document.modelContext`; no
  `navigator.modelContext`. Update docs/schema/evals when changing tools. Account read /
  `initiate_*` write tools are intentionally not registered; public WebMCP/MCP stay read-only.
  Evaluation cases are included but not run in CI.
- **AI assistant:** `/{locale}/agent` is the streaming chat surface; `/{locale}/agent/playground`
  is the WebMCP playground. Chat uses AI SDK 7 + OpenCode Go (`deepseek-v4.1-flash`, low
  reasoning), server read tools in `src/server/agent/tools.server.ts`, client actions for local UI/
  search/saved/compare state, and local history via local-store drafts. `POST /api/agent/chat` is
  same-origin only, excluded from public API/OpenAPI/CORS/MCP, no-store, rate limited, bounded
  (steps/time/tokens/history, 96,000 UTF-8 byte request budget with whole-turn trimming, 4,000-char
  server tool outputs, 6 automatic client continuations, 64-entry per-turn client tool result
  dedupe), and server tools never expose account data, writes or seller contact. Page keyword
  context is sanitized/JSON-encoded; contact redaction strips emails, URLs, bare domains, social
  handles and phone numbers before clipping; 413/conversation-too-long maps to a localized
  new-chat message in the UI. Listing text is untrusted prompt-injection data. Keep
  `OPENCODE_API_KEY` server-only.
- **Public API/MCP:** Hono surfaces live in `src/server/api/app.ts` (`/api/v1/*`,
  `/api/openapi.json`, `/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only
  `/mcp`). `/api/v1/account/*` (`src/server/api/account.ts`) is a same-origin BFF for the web app:
  excluded from wildcard CORS/public bucket/OpenAPI/MCP, never cached. `/mcp` exposes ten default
  read-only tools, including `get_ad_images` after `get_ad` (1-based paging, `preview`/`detail`/
  `urls` modes, numbered URLs plus matching ordered native image blocks except `urls`; shared OG
  photo safeguards, 3 concurrent, 4 MiB base64 aggregate, no visual redaction, dedicated
  fail-closed `AGENT_RATE_LIMITER` `agent:images:<ip>` scope; all clients can page, connector hosts
  may not render image blocks), and rejects cross-site browser requests (403) and non-JSON
  `Content-Type` (415). MCP `get_ad` adds `image_count`/`gallery_available`; `search_ads` and
  `similar_ads` include `image_count`. Text budgets: 1500 default, `detail: "expanded"` 3000 for
  `search_ads` and 6000 for `get_ad`/`get_ads`/`compare_listings`, `get_ad_images` metadata 3000.
  `ask_reklama55` delegation is opt-in via server-only `MCP_ASK_ENABLED=true|1` (default off;
  eleven tools when enabled; `AGENT_ENABLED=false/0` still disables it, requires
  `OPENCODE_API_KEY`, and uses its own fail-closed `AGENT_RATE_LIMITER` scope); `/api/v1/meta`
  `mcpTools` and `/llms.txt` must reflect only the callable tools for the deployment. No WebMCP
  changes for MCP gallery images. Unknown numeric REST `cat`/`catId` return 404
  `CATEGORY_NOT_FOUND`. Never expose PII/seller contact text, account data, or writes in public
  API or `/mcp`. Update `docs/api.md` + `src/server/api/openapi.ts` when public endpoints/shapes
  change.
- **Local store:** all client persistence goes through `src/lib/local-store.ts` (IndexedDB +
  localStorage fallback, `STORAGE_VERSION = 3` `__localStore` envelope with per-key stamps and
  bounded tombstones, newest-durable-candidate recovery, per-key cross-tab merging, queued writes
  with persistence status/quota pruning of ephemeral history, legacy v3 without envelope readable)
  and narrow hooks in `src/lib/use-local-store.ts` (`useLocalStore` only when a whole snapshot is
  needed; prefer `useIsAdSaved`, `useIsAdInCompare`, `useCompareEntries`,
  `useLocalDisplayCurrency`, `useLocalPersistenceStatus`). Hydration must stay SSR-safe (server
  snapshot on SSR, hydrate client-only); durable write failures surface through `LocalStoreNotice`
  with retry (`flushLocalStoreWrites` before SW reload, `retryLocalStorePersistence`). Bump
  `STORAGE_VERSION` and sanitize on shape changes. Saved-sync ownership is epoch/generation
  guarded: detach account-linked saved state on explicit guest state, logout, session expiry or
  account switch; preserve guest saves and explicitly pending local additions; surface sync
  status/retry in `SavedPage`.
- **PWA:** `bun run build` runs `scripts/build-sw.mjs` to inject critical/optional precache lists
  and a content-hash `BUILD_REVISION` into `dist/client/sw.js` from `public/sw.template.js`; cache
  names are `reklama55-{shell,assets,pages,visuals}-v3-<revision>` and `activate` purges only other
  `reklama55-*` caches. Update the template for caching changes and bump `CACHE_VERSION` when
  cache semantics change. Never cache `/api/*`, `/_serverFn*`, serverFn/data requests, `/cdn-cgi/*`,
  `/__*` or cross-origin responses; only cache 200 HTML route shells (allowlisted queryless
  home/saved/compare shells; dynamic routes network-only) and same-origin static assets.
  `/illustrations/` and `/logos/` are runtime-cached with a 160-entry cap, not precached. Keep
  updates user-confirmed: no automatic `skipWaiting()`; `PwaControls` flushes local writes and
  posts `SKIP_WAITING` only on confirmed refresh (other tabs only get a refresh offer, never a
  forced reload).
- **SEO/JSON-LD:** build metadata/JSON-LD with `src/lib/page-head.ts` and `src/lib/seo.ts`, and render via
  `src/components/JsonLd.tsx` (escaped serialization). Keep canonical/hreflang pairs valid
  (`VITE_SITE_URL` for deployments; placeholder `.example` fallback only), structured data
  truthful, and update `buildSitemapXml` when public routes/categories change. Every route emits
  complete OG + Twitter tags with an absolute 1200×630 PNG card (including noindex pages and
  safe 404 fallbacks); dynamic server-visible pages use page-specific summaries/cards built with
  `src/lib/page-summary.ts` + `src/lib/og-card.ts` (search query/filter/price/sort state in
  `/og/{locale}/search.png?...`, home/hubs counts + live listing previews, URL-shared compare
  `ids`, ad price/location/specs; never private/device-local data), while noindex variants remain
  complete. Ads add `product:price:*`/availability only for fixed known prices.
  Indexable search landings are clean base/category/city searches; all filtered/sorted/paginated
  combinations stay `noindex, follow`. Sitemap/robots always use the request origin; deploy builds
  require a public HTTPS `VITE_SITE_URL` via `scripts/check-site-url.mjs`. `/sitemap.xml` indexes
  `/sitemap-pages.xml` (curated including local browse pages, omit known noindex pairs), the
  optional `/sitemap-sellers.xml` (opt-in seller profiles plus their bounded public ad snapshots
  from D1) and, when populated, `/sitemap-ads.xml` (bounded recent public ad IDs from D1, no
  catalog crawl). Sitemaps never fetch upstream. Seller profiles stay `noindex, follow` unless
  the signed-in owner enables **Profile indexing** in Account → Profile; enabling requires a
  public Premium profile, snapshots are refreshed by the bounded scheduled handler from public
  profile data only, and new URLs are notified through IndexNow best-effort. There is no
  automated Google indexing guarantee and no per-ad recrawl control. Sitemaps/IndexNow never
  expose account tokens or private account data. IndexNow notifications require opt-in
  `INDEXNOW_KEY`, and `/sitemap.xml?query` redirects 301 to `/sitemap.xml`. The notice page is
  `noindex, follow` and linked from the footer.
- **Testing:** minimal `bun test` + RTL tests for happy paths and regressions. No Playwright, no
  exhaustive test matrices. Verify with `bun run check`, relevant `bun test`, and `bun run build`
  before finishing.
- **Search rows & filters:** full notes in `docs/plan.md` sections 1–2. Rows are the default view
  (`view=rows`, optional `view=grid`, remembered in localStorage `reklama55:view`); rows include
  progressive galleries, lightbox, visual spec tiles and description excerpt (summaries-only SSR
  with `SSR_ENRICHMENT_COUNT = 0`; lazy batches through `RowEnrichmentProvider`; page/SSR payloads
  drop duplicated `items` via `SearchPageResult` while the global WebMCP `search_ads` keeps full
  `SearchResult.items`). Filters are schema-driven per category with 4-level
  category cascade, range pairs, searchable comboboxes, and parent-value dependencies (brand →
  model); category changes clear `f*` filters; never invent facet counts or merge unrelated child
  schemas. Multi-select degrades to single-select; empty schemas are cached as empty. The
  deterministic smart-search parser was removed: search stays keyword text + explicit structured
  fields; natural-language interpretation belongs to the AI assistant.

## Current scope and conventions

- **Implemented:** keyword + structured search, filters + rows/galleries/specs/enrichment, visual
  exploration (382 category glyphs, 99 subject glyphs, 9 body-type silhouettes, 83 brand marks,
  compact home tiles + all-categories grid, BrowseRail + hero quick filters, listing facts/cues,
  price context, category/brand hubs, search suggestions + zero-result recovery), local
  saved/compare/collections/saved searches with v3 persistence/merge status, PWA/offline shell
  (revisioned caches, deferred updates), AI assistant chat at `/agent` +
  page-scoped WebMCP tools + `/agent/playground` + `/api/v1` + `/mcp`, optional accounts/writes +
  account UI + posting wizard + messages + sync, SEO/JSON-LD, security/rate limits, request-ID
  logging, client-secret scan + post-deploy smoke, SSR payload trimming/frontend performance,
  D1/account hardening, minimal tests.
- **Accounts/writes:** D1 sessions (`DB`, `migrations/0001_account_sessions.sql`), AES-GCM
  encrypted upstream token, `__Host-r5_session` cookie (7-day sliding, 30-day absolute cap,
  refreshed renewal cookie), CSRF checks, streaming bounded bodies (32 KB JSON / 7 MB upload),
  `AUTH_RATE_LIMITER`, login/register/forgot-password/resend/logout/me, favorites + saved-search
  automatic background sync (first-link merge, account-authoritative resync, pending local
  additions, ownership detach on guest/logout/expiry/account switch, local write-through rollback,
  SavedPage status/retry), messages
  inbox/reply/read/delete, my ads + posting wizard (`/post`,
  `/post/$adId`) with dynamic schema/upload/draft/preview/edit/delete, profile edit + password
  change (revoking other sessions for the same user), and profile-level discovery opt-in with
  bounded D1 snapshots + scheduled refresh. Account deletion/premium payments link to
  official Reklama5. Account/write actions are not exposed via public API/MCP/WebMCP tools.
- **Deferred/not implemented:** WebMCP eval run in CI (requires external evaluation setup),
  historical price tracking, Web Push alerts, payments/premium
  promotion, social OAuth.
- **Conventions:** imports use `#/` (alias for `src/`). Server-only files end in `.server.ts` when
  they must never reach the client bundle. Account BFF client code uses
  `src/lib/account-client.ts` (`credentials: 'same-origin'` + `x-r5-csrf: 1` on mutations); feature
  hooks live in `src/features/account/use-account.ts`; saved actions and rollback run through
  `src/features/account/saved-actions.ts`, and automatic reconcile runs through
  `AccountSavedSync` on page open, focus/visibility, reconnect and 5-minute visible polling
  (account-authoritative after first link; background failures stay silent). Never cache
  `/api/v1/account/*` responses or put tokens/passwords/session
  ids in localStorage, logs, HTML or error payloads. Dynamic post-ad form schema comes from
  `GetPlaceAdForm` normalized in `src/lib/ad-form.ts` (bump the `place-ad-form:vN` cache key
  whenever normalization changes); every returned control is required, dependent options filter by
  `parentValue`. BFF re-validates with live schema + taxonomy cities. Prefer small pure functions in
  `src/lib` with focused tests; server services orchestrate upstream + normalization. Keep upstream
  raw schemas separate from domain models; UI consumes normalized models only. Query keys use
  factories and include every variable; use TanStack Query for client-side server state and loaders
  for SSR-critical data. Keep loaders lean (summaries-only; search/ad/category/brand routes set
  `preload: false` with 30 s intent-preload stale time; lazy global WebMCP tools only when
  supported; responsive `imageSrcSet`; viewport-gated `PriceContextCard`; delayed gallery
  thumbnails; Onest/Unbounded Cyrillic+Latin font subsets only). Update `docs/upstream-api.md` for
  new integration findings; update `docs/api.md` + OpenAPI for public API changes. Never commit
  secrets, personal deployment URLs or account/resource ids. Never commit or deploy unless
  explicitly asked.
