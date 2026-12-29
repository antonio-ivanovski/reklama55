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
- Keyword search with explicit category, city, price and schema-driven property filters; natural-language discovery is handled by the AI assistant.
- Saved ads, saved searches, compare (up to 4), collections with notes; local-first, automatically
  merged and resynced with the signed-in account (account-authoritative after first device link,
  preserving pending local additions, detaching owned state on guest/logout/expiry/account switch,
  and surfacing sync status).
- Price context on ad pages from comparable API results.
- PWA: installable, offline shell and offline saved ads.
- Optional account and posting flows through a same-origin server BFF: login, register, forgot
  password (the service emails a generated new password), logout, favorites, saved searches,
  messages, my ads, create/edit/delete ad with photo upload, profile basics and password change.
- AI assistant chat at `/{locale}/agent` (AI SDK 7 streaming with OpenCode Go; multiple local conversations) + WebMCP playground at `/{locale}/agent/playground` + OpenAPI + `llms.txt` + dual-era read-only `/mcp` (ten default read-only tools; bounded `ask_reklama55` delegation only with opt-in `MCP_ASK_ENABLED=true|1`).

**Out / deferred:**

- **General background jobs.** Only opt-in alert checks, delivery and cleanup run on a schedule.
  Lazy caching replaces taxonomy refresh jobs.
- **Web Push alerts and historical price tracking.** Keep only the latest observed price for
  comparisons and the change shown in a notification.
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

- Home: universal keyword search with suggestions, category-specific fields and location,
  compact illustrated category shortcuts with an expandable directory, local recent activity,
  clearly labeled promoted listings and recently added listings.
- Search: URL-driven state (`q`, `cat`, `city`, `priceFrom`, `priceTo`, dynamic `f*` property
  filters, `sort`, `view`); criteria-bound cursor stream with a Load more button (up to 45 visible
  items per web batch). Clean searches also link to bounded, server-rendered continuation pages
  `/{locale}/results/{2..4}` (`noindex, follow`); matching legacy `?page=` links redirect there.
  `mode=all` opens the full filterable stream from a curated preview without redirecting back;
  **rows view is the default** with optional grid toggle; single filter rail card on desktop, full-height filter sheet on mobile.
  All property facets live in `FilterForm`: compact
  category picker (branching tree from the active branch with breadcrumb, rich tile visuals and
  search jump), identity control (brand + dependent model composed into one smart brand+model
  combobox, or standalone brand), keyword, location, unified price range, remaining primary
  controls (cars: year, mileage), then a collapsible „Повеќе филтри“ group with an active-count
  badge (fuel, body, gearbox, advanced controls). Desktop applies filters live (chips/selects
  immediately, keyword/price/ranges debounced ~350ms, `replace` navigation, no remount/focus loss);
  the mobile sheet batches edits behind a sticky `Прикажи резултати` + Clear footer. Searchable
  filters put the search input first in the options popover; the brand+model combobox searches
  pairs across brands and models and keeps brand drill-down open. One results toolbar holds
  source total and loaded visible counts, sort, list/grid toggle, save search and compact removable
  active-filter chips + clear all; Load more appends deduped entries with loading/error retry/end
  states; promoted and organic sections use calm text labels + hairline separation; when a price
  range or `price_asc` sort is active, contiguous runs of unusable-price listings render as
  minimalist full-width hidden-segment dividers („N огласи со невалидна цена“ / “N listings with
  invalid price”) that expand lazily inline and stay out of eligible results; price ascending
  option; zero-result recovery links (clear price/city/category/query).
- Listing rows and grid cards: progressive gallery (low-res first, lazy full-res upgrade, inline
  carousel/lightbox; row cards show one main photo + counter + arrows without a thumbnail strip);
  **`SpecLine`** compact inline metadata row with tiny value visuals (logo, body silhouette,
  fuel/gearbox glyph, swatch, floor/tally) + values separated by `·` and a quiet `+N` passport
  popover — identity text already repeated in the title is omitted; ad detail, the passport and
  compare use flat hairline spec cells with the same inline value visuals, no boxed tiles, tinted
  icon slots, uppercase micro-labels or value frame pills (compare keeps its shared/different/missing
  highlights and cues). Plain bold prices sit outside the photo with related discounts; quiet status cues keep company/new/urgent; price-per-m² for
  property listings when area is known (including enriched card specs); missing photos use `ListingFallback`
  (category illustration on a soft tone + „Нема слика“/“No photo”). SSR renders summaries; a shared visibility-driven provider enriches listings lazily.
- Category and brand hubs: landing pages built from the taxonomy (`/{locale}/c/{categorySlug}` for
  the curated categories) and curated brand seeds (`/{locale}/b/{brandSlug}`) with brand logo, model
  chips for cars, listing grid, JSON-LD and sitemap entries.
- Browse: `/{locale}/browse` links categories, brands, price guides and a curated set of seven
  subcategories, eight cities and 32 local category pages. Clean matching searches redirect to
  `/{locale}/browse/{slug}`. Landings with fewer than three results stay `noindex, follow`.
- Price guides: static `/prices` index and per-model `/{locale}/prices/{slug}` pages for verified
  car seeds show structured model and year-band estimates (typical low/median/typical high, sample
  size, caveat), active listings and links to the exact filtered search; static sitemap entries,
  canonical/hreflang metadata, `noindex, follow` when unavailable/insufficient, and no Offer or
  aggregate valuation JSON-LD. See `docs/price-guides.md`.
- Ad detail: server-rendered related category, brand and model-guide links; structured data
  includes known vehicle, product or housing attributes without inventing offers.
  Gallery with thumbnails/lightbox, price + discount + price-per-m², title, location,
  date, consolidated calm hairline spec grid (`<dl>`, flat value-aware cells with inline visuals,
  same descriptors as cards via `SpecLine`), sanitized description with highlighted http(s) links,
  phone numbers (`tel:`), email addresses (`mailto:`) and Viber/WhatsApp/mail channel mentions
  rendered as safe method-colored icon chips/anchors (a nearby number/email overrides the listing
  seller's phone/email fallback), richer seller card (slogan,
  description excerpt, company-only address, website/social links, phone/email shown by default
  with `tel:`/Viber/WhatsApp/`mailto:` intents, Premium `latestAds` list with seller-page link),
  share, save, compare, source link, similar ads, price context (structured criteria chips,
  typical low/median/typical high, sample size, position when reliable, basis-aware caveat and
  exact-filter similar-search link; hidden when null/suspicious), video badge and source-report
  link.
- Premium seller profile at `/{locale}/seller/{sellerId}`: `GetPremiumUserInfo` profile header
  (logo/cover, verified/premium/company status, location, description/slogan, website/socials,
  company address, categories, contact intents shown by default) and all compact seller ads in a grid
  with cached server-side paging; non-Premium/empty sellers are 404 and never linked. Seller pages
  are `noindex, follow` by default, have no JSON-LD and use a dynamic seller OG summary card.
  The signed-in owner can enable **Profile indexing** in Account → Profile for a public Premium
  profile: the profile pair and its public ad URLs (a bounded fair share, up to 1,000) join
  `/sitemap-sellers.xml` (in `/sitemap.xml` when populated), a bounded scheduled refresh updates
  the public snapshot and submits new URLs through IndexNow, and the seller page becomes
  indexable. Disabling removes the
  snapshot from the sitemap and returns the page to `noindex, follow`. Seller pages and indexing
  state remain absent from public API/MCP/agent tools and contact details stay out of metadata/OG
  cards.
- Compare, Saved (Ads / Searches / Collections), Account (messages, my ads, profile,
  login/register/reset), Post ad wizard.
- Header & preferences: compact white sticky header with primary navigation, account action on the
  right, one prominent `Објави оглас` CTA, and a single language + €/MKD display preferences
  popover (also inside the mobile menu; locally persisted at pegged 61.5 MKD/EUR, converted values
  prefixed `≈`); recently viewed ads (last 12) and recent searches (last 10) stored locally with
  clear actions.
- AI assistant at `/{locale}/agent`: streaming chat with structured server read tools (search, listing detail, filters, categories/cities, price context, similar ads) and client UI actions (apply search, open listing, save for confirmed guests, compare). Assistant access through navigation and contextual actions; multiple local conversations persist through the local store with migration from the earlier single-chat draft. The WebMCP playground lives at `/{locale}/agent/playground`.

Design direction lives in `docs/design.md`. Public positioning copy appears in the footer,
the public `/{locale}/notice` page, API metadata/disclaimer, discovery files and the
README/NOTICE.

## Architecture

- **Bun** package manager; React 19; **TanStack Start** + TanStack Router + TanStack Query; Vite.
- **Cloudflare Workers** via `@cloudflare/vite-plugin` + Wrangler; Workers Logs + Traces enabled.
- Tailwind CSS v4 with custom design tokens; self-hosted Unbounded + Onest fonts; custom UI
  primitives (cva/clsx/tailwind-merge) and accessible primitives as needed.
- Zod 4 schemas as boundary and contract source; Hono for `/api/v1`; OpenAPI 3.1 generated from
  schemas; read-only `/mcp`.
- **AI assistant:** same-origin streaming endpoint `/api/agent/chat` using AI SDK 7 (`streamText`,
  bounded tool loop, UI message streams) and the OpenCode Go provider (`deepseek-v4.1-flash`, low
  reasoning, stable conversation session id sent as `x-opencode-session`, server-only
  `OPENCODE_API_KEY`). Server read tools use shared search-window, taxonomy, filter-resolution and
  listing-evidence capabilities; client action tools update search/listing/local saved/compare
  state. No account, write, payment or seller-contact tools. Multiple chat conversations persist
  locally through the local store drafts.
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
- No full-catalog index. Search combines keyword text, explicit category/city/price/schema-validated
  filters, upstream sorting/pagination and caching; the AI assistant interprets natural-language
  requests into those structured fields.

## Search

- API maps: `q`, `cat`, `city`, `priceFrom`, `priceTo`, `SortByPrice=1`, `f<id>=<v>`,
  `f<id>_from/to` (upstream source pages are internal cursor state; public search/API/MCP/AI/WebMCP
  surfaces use criteria-bound cursors with 45-item web batches and bounded scans).
- The search box is plain keyword text; category, city, budget and property filters are explicit
  structured fields displayed as removable chips and applied through URL state. Natural-language
  requests are handled by the AI assistant, which resolves taxonomy ids and schema-validated filter
  values with tools before calling structured search.
- **Dynamic filters** for every category: schema loaded from `GetSearchProperties?catId=` (cached,
  including empty schemas; bump the `filters:vN` cache key when normalization changes), range pairs
  combined, placeholder options removed, chips for short option sets and searchable comboboxes for
  longer lists, and option parent values turned into dependent filters (brand → model). Controls
  grouped primary / more with selected-value/count feedback; desktop applies live (immediate for
  selects/chips, ~350ms debounce for text/ranges, replace navigation, focus preserved), mobile
  bottom sheet uses draft + sticky Apply; no invented facet counts. Categories without filters show
  core filters + child drill-down hint.
- **Category cascade:** 4-level taxonomy (observed 26/356/863/195 = 1,440 live nodes in the
  2026-12-16 snapshot). Branching tree category picker starting at the active branch (breadcrumb
  up, rich category tiles, drill-down rows with leading „Сите/All“ selection, flat search jump);
  property facets live in the sidebar filter card. Searchable comboboxes/pickers place the search
  input first before the list. Selecting/changing category applies immediately, clears all
  property filters and loads the new schema. Parent categories with empty schemas rely on child
  drill-down; do not merge unrelated child schemas.
- Promoted ads flagged by the API are shown under a quiet labeled promoted header; organic results
  keep source order; price ascending (`SortByPrice=1`) is supported.
- **Rows default:** listing rows/cards with gallery, `SpecLine` inline value-aware metadata,
  identity visual, plain price and compact actions; optional grid toggle persisted
  in URL/localStorage. Rows render low-res images immediately and lazily upgrade visible primaries
  to full-res; other slides/lightbox load big images on demand. Descriptions/full specs come from
  `GetAdById` for visible cards via
  `RowEnrichmentProvider` batches with bounded concurrency, cached detail and partial-failure
  tolerance.
- Price context uses a structured comparable engine (no brand/category fallback): mapped car,
  property, electronics or conservative generic cohorts from detail specs + category filter
  schema, sampled through price-sorted pages and cached; robust log-price outlier trimming, typical
  low/high quartiles, conservative reliability assessment (`ok`/`suspicious-low`/`suspicious-high`)
  and a gated robust log-linear model-regression fallback for sparse car/property cohorts. Results
  disclose structured criteria/filters, basis, sample size and caveat; the UI hides suspicious/null
  context and surfaces warn agents/API/MCP instead of claiming fair/below-median prices. Fixed EUR
  and pegged MKD target/sample prices are supported in EUR output.
- **Price plausibility:** deterministic normalization treats implausibly low fixed prices for the
  listing's category family (after pegged EUR/MKD conversion; parts/accessory categories excluded)
  and unmistakable absurd high sentinels as negotiable at server service boundaries and local-store
  sanitization, so UI, API, agent, OG, JSON-LD and notification surfaces treat the price as absent;
  statistical high-outlier handling remains deferred.
- Detailed filter/row design and task notes: `docs/plan.md`.

## Visual system and assets

- App chrome uses `lucide-react` (no emoji); content iconography uses one self-hosted custom
  ink+tone SVG family. Every category resolves through `CategoryVisual`/`CategoryVisualTile` +
  `getCategoryIllustrationSlug` (`public/illustrations/categories/`, `src/lib/category-visuals.ts`,
  generated `src/lib/category-icon-map.ts`): 382 unique level-1/2 glyphs and a same-family mapping
  for all observed taxonomy nodes (unknown IDs use family keyword rules or `other.svg`). Filter,
  spec and filter-option subjects use `SubjectVisual` (`public/illustrations/subjects/`, 99 glyphs,
  `src/lib/subject-icons.ts`); `FilterIcon`/`FilterIconTile`, `SpecLine`/`SpecTiles`/`SpecGrid`/
  compare and filter option chips render them. Brand marks use `BrandLogo` with self-hosted
  monochrome Simple Icons SVGs (`public/logos/brands/`, `src/lib/brand-logos.ts`, CC0 +
  `THIRD_PARTY_NOTICES.md`) and monogram fallback. Car body chips use the 9 redesigned ink
  silhouettes in `public/illustrations/body-types/`. Missing listing photos use `ListingFallback`
  with the category illustration. All custom SVGs are validated by `test/visual-assets.test.ts`.
- See `docs/design.md` for art direction and asset constraints.

## Accounts, writes, security

- Optional account features use a same-origin server BFF at `/api/v1/account/*` (not in public
  OpenAPI/MCP, no wildcard CORS, `Cache-Control: no-store`). The browser never holds the Reklama5
  session token; sign-in is exchanged server-side and the token is encrypted at rest with AES-GCM in
  D1 `sessions`, keyed by the SHA-256 hash of a random session id (`SESSION_ENCRYPTION_KEY`
  optional; otherwise derived from server-only `UPSTREAM_PROXY_TOKEN`). Cookie
  `__Host-r5_session` uses `HttpOnly; Secure; SameSite=Lax; Path=/` with a 7-day sliding expiry,
  a refreshed cookie when renewal advances expiry, and an absolute 30-day cap from creation.
  Password change revokes other sessions for the same user. Account BFF JSON mutations read at most
  32 KB and multipart upload requests at most 7 MB through streaming byte-bounded readers (413 on
  invalid/oversized `Content-Length` or over-budget streams before parsing or upstream calls).
  Mutations require same-origin `Origin` and `x-r5-csrf: 1`; `AUTH_RATE_LIMITER` scopes (`login`,
  `register`, `password`, `upload`, `draft`, `write`) fail closed on limiter errors; public GET limiter uses the
  `account` bucket. Passwords are forwarded once and never stored, logged or included in HTML.
- Write tiers: W1 identity (login/register/forgot-password generated-password email/
  resend-verification/logout/me); W2 favorites + saved searches with first-link local merge,
  canonical dedupe, account-authoritative background resync (page open, focus/visibility,
  reconnect, 5-minute visible polling), optimistic write-through rollback, pending local additions
  preserved without resurrecting remote deletions, ownership teardown on explicit guest state,
  session expiry, logout or account switch, and sync status/retry in SavedPage; W3 messaging (inbox received/posted, unread counts, thread,
  reply, mark read, delete); W4 my ads list/stats, dynamic category-driven post/edit form from
  `GetPlaceAdForm?catId=`, photo upload (multipart request ≤7 MB, JPEG/PNG/WebP ≤6 MB magic-byte
  checks, main photo/reorder/remove), local draft autosave/restore, preview + explicit publish confirmation, double-submit
  guard, delete confirm; W5 profile edit + password change. Account deletion, premium features,
  payments and social OAuth remain on the official Reklama5 site.
- Container proxy allowlist is limited to GET/POST `https://reklama5.mk/apiWeb/...` plus POST only
  to exact `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (bounded body/timeout, no redirects);
  direct mode enforces the same allowlist.
- Third-party listing/account content is never trusted as HTML or instructions: sanitize
  descriptions, strip HTML from titles/subtitles and messages, allowlist image/video/attachment
  hosts, no raw HTML injection, and treat agent-visible text as data.
- See `docs/security.md` for controls, CSP notes and responsible disclosure.

## Agent layer (AI assistant + WebMCP)

### AI assistant

- In full and mini chat, `ask_question` guides broad purchases with one batched card of up to
  four skippable single- or multiple-choice questions (stepper UI, one combined reply, at most one
  follow-up round) and free-text replies. Specific searches proceed directly.
  Optional `research_product` provides external sources for specifications and buying advice;
  local listing tools supply available offers and prices. Questions, replies and references
  persist in the same local conversation history.

- Same-origin streaming endpoint `POST /api/agent/chat` (not part of the public API, OpenAPI, CORS or MCP) with `Cache-Control: no-store`, same-origin `Origin`/`Sec-Fetch-Site` checks, a byte-bounded 96 KB request reader, validated/replayed UI history (bounded to 30 messages / 20k text chars / 40k serialized payload, whole-turn trimming) and `AGENT_RATE_LIMITER` (20/60s per IP, fail-closed).
- Uses AI SDK 7 (`streamText`, bounded multi-step tool loop, UI message streams) with the OpenCode Go provider: model `deepseek-v4.1-flash`, low reasoning effort, stable per-conversation session id sent as `x-opencode-session`, own User-Agent, and server-only `OPENCODE_API_KEY` env secret. An `AGENT_ENABLED=false` kill switch disables chat. The shared runtime policy caps interactive chat at 8 steps, 12 server tool calls per run (parallel-safe request-local guard), 1,400 output tokens and 60s total with per-step/tool timeouts; the final step is forced text-only so complex lookups still end with a concise answer. Completion logs contain bounded usage and timing aggregates only.
- Server read tools: `search_ads`, `get_ad`, `get_filter_options`, `list_categories`, `list_cities`, `get_price_context`, `get_similar_ads`. Client action tools: `apply_search`, `open_ad`, `toggle_saved_ad`, `compare_ads`. No account reads/writes, messaging, posting, payments or seller contact fields; contact details in listing text are redacted from tool output and listing content is untrusted data. `search_ads` accepts bilingual category/city names or ids, resolves structured filter names/aliases with dependency validation, applies the shared cursor stream (eligible fixed prices only when a price constraint/sort is active) and returns criteria-bound `nextCursor` continuation. `get_price_context` and `get_similar_ads` are source-backed reads.
- Client actions are guest-safe: `toggle_saved_ad` saves locally only for explicit guests and otherwise returns a manual listing-page handoff without mutating account state; compare replacement is atomic. Multiple local conversations persist under `agent-chat:v2` with a bound per conversation and total, migration from the v1 single draft, safe switching that stops/waits for in-flight work and invalidates stale navigation/tool outputs.
- Chat UI renders search and similar-listing results as a compact expandable strip, price-context cards and action notes, plus an accessible conversation list; streaming text is rendered with a safe Markdown subset (no raw HTML, allowlisted links), including compact paragraph-plus-list formatting, and keeps the thinking indicator visible until assistant content appears. Answers weave listings in through `[[ad:ID]]` references resolved only against listings the conversation's tools returned (cards, pick cards with the assistant's reason, inline chips; unknown ids fall back to a `#ID` link).
- The transcript follows streaming output only while the reader stays at the bottom; scrolling up stops auto-follow until they return to the bottom or use the jump button. The composer floats as a compact pill (1 row empty, up to 3 rows at rest, ~6 while focused); the accuracy note and WebMCP/MCP links show only on the empty full-chat screen.
- On search pages, "Ask assistant" and the zero-result "Ask the assistant for alternatives" open the mini chat in place (`openAssistant`, link fallback to `/agent`), with search-aware suggestions and a prefilled, unsent prompt.

### Public MCP

- `POST /mcp` is the stateless read-only MCP endpoint (same public rate bucket, `Cache-Control: no-store`, JSON `Content-Type` required or HTTP 415, cross-site browser requests rejected with HTTP 403, 64 KiB byte-bounded body). Dual-era protocol support: legacy `initialize` negotiation for `2025-03-26`, `2025-06-18`, `2025-11-25` and modern `2026-07-28` requests with `MCP-Protocol-Version`, `_meta` version, `Mcp-Method` and `Mcp-Name` validation, `server/discover`, and structured JSON-RPC errors (`HeaderMismatch`, `UnsupportedProtocolVersionError`). Successful tool listings include `outputSchema`; successful tool calls include matching `structuredContent` and bounded text JSON, and `get_ad_images` also appends matching ordered native image content blocks in `preview`/`detail` modes (none in `urls` mode).
- Tools: default ten read-only tools `search_ads`, `get_ad`, `get_ad_images`, `get_ads`, `compare_listings`, `get_filter_options`, `list_categories`, `list_cities`, `get_price_context` and `similar_ads`, plus opt-in `ask_reklama55` only when server-only `MCP_ASK_ENABLED=true|1` (eleven tools when enabled). Text outputs are bounded to 1,500 characters by default; `detail: "expanded"` raises the budget to 3,000 characters for `search_ads` and 6,000 characters for `get_ad`, `get_ads` and `compare_listings`; `get_ad_images` metadata is bounded to 3,000 characters. Results preserve per-id lookup statuses, use shared taxonomy/filter/listing capabilities, redact contact details before clipping, and expose explicit truncation/continuation metadata. `get_ad` adds `image_count` and `gallery_available`, while `search_ads` and `similar_ads` include `image_count` on listing items. No accounts, writes, seller-contact text fields or raw third-party HTML.
- `get_ad_images` returns `{ id, mode, total_images, images: [{ index, url }], failed_indices, next_start }` for one listing: `mode` is `preview` (default; medium previews, default/cap 6), `detail` (big images, default/cap 3) or `urls` (big URLs only, default/cap 12); paging uses 1-based `start`/`limit` or unique positive 1-based `indices` (up to the mode cap) instead of `start`/`limit`; `next_start` is `number | null`. `preview` and `detail` return matching ordered native image blocks; `urls` returns no image blocks. Every client can page with `next_start`, though connector hosts may not render native image blocks. Images are fetched only from allowlisted HTTPS Reklama5/r5 URLs under shared OG safeguards (manual redirects, 1.5 s timeout, 3 MB per-image cap, JPEG/PNG Content-Type and magic-byte sniffing), at most 3 concurrent fetches, 4 MiB base64 aggregate per response; failures appear in `failed_indices`. Photos are not visually redacted. `get_ad_images` uses a dedicated fail-closed `AGENT_RATE_LIMITER` scope `agent:images:<ip>` (20/60 s per IP), independent of the general `/mcp` bucket.
- `ask_reklama55` is opt-in and disabled by default (absent from `tools/list`, instructions, `/api/v1/meta`, and unknown-tool calls unless `MCP_ASK_ENABLED=true|1`). When enabled it is controlled read-only delegation through the shared server runtime: `AGENT_ENABLED` kill switch, server-only `OPENCODE_API_KEY`, independent fail-closed `AGENT_RATE_LIMITER` bucket (`agent:delegation:*`), delegated policy (4 steps, 6 read-only catalog calls, 800 output tokens, 30s timeout, read-only allowlist excluding all client actions and recursive delegation), per-call random provider session id, and a compact structured result (`answer`, up to 4 listings and 2 price contexts) whose evidence comes only from actual tool results cited in the answer. Questions, answers and provider errors are never logged.

### WebMCP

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
- Public agent surfaces: SSR HTML, JSON-LD, `/llms.txt`, `/api/openapi.json`, dual-era read-only `/mcp`
  (ten default read-only tools, plus opt-in `ask_reklama55` delegation only when
  `MCP_ASK_ENABLED=true|1`; eleven when enabled), `/agent` AI assistant chat with
  multiple local conversations, and `/agent/playground` WebMCP playground using real
  `getTools`/`executeTool` when supported. Account tools are never exposed cross-origin.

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
4. **Agent layer:** WebMCP tools, JSON-LD, OpenAPI, `/llms.txt`, `/mcp`, AI assistant at `/agent`, WebMCP playground at `/agent/playground`.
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
  (static assets and 200 HTML route shells only; never API/serverFn/cross-origin data); AI assistant
  chat at `/{locale}/agent` with streaming OpenCode Go tool calling; WebMCP playground at
  `/{locale}/agent/playground`; page-scoped WebMCP tools; public read-only `/api/v1/*`, OpenAPI 3.1,
  `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only `/mcp`; SEO
  metadata/canonical/hreflang/JSON-LD on home/search/ad; custom iconography; CSP/security headers/
  rate limits/request IDs/structured error logs.
- **Visual exploration:** custom category illustrations covering the observed taxonomy, 99 subject
  glyphs, 9 car body silhouettes, 83 monochrome Simple Icons brand marks, illustrated home
  directory, live sidebar filter card, `SpecLine` inline value
  visuals, `ListingFallback` no-photo state, listing facts/cues, price context, category and brand
  hubs, search suggestions + zero-result recovery, recently viewed/searches, grouped language +
  €/MKD preferences.
- **Accounts and writes:** same-origin account BFF on D1 sessions with AES-GCM token encryption,
  `__Host-r5_session` cookie, CSRF origin/header checks and `AUTH_RATE_LIMITER`; real
  `/{locale}/account` auth panel + dashboard tabs (My ads, Saved link, Messages with unread badge,
  Profile/password) and `/{locale}/post` / `/{locale}/post/$adId` posting composer (category cascade,
  live dynamic schema with brand → model dependency, validation, image upload/preview/reorder/main
  photo, draft autosave, preview/publish confirmation, edit locked-title limitation, delete).
  New ads start with photos and a short note. Sellers can fill in the form manually or request
  a draft in the current language. Photo assistance starts checked; only the explicit draft
  action shares the note and up to three selected local thumbnails with OpenCode Go. A restored
  listing photo without local bytes is not sent. Suggested fields remain editable. Documented
  details in a photo can inform the draft, but apparent condition is not proof of service history,
  warranty, mileage or mechanical soundness. The seller reviews the listing before publishing.
  Discovery identifies candidate products and narrows dependent models before category-specific
  composition. Public references can help distinguish models but cannot establish an individual
  item's configuration. Only meaningful ambiguities warrant a skippable clarification (two
  questions at most). Temporary objects and photo commentary are excluded from ad copy.
  Official links remain for account deletion and premium/payment features. Tested with unit/RTL
  tests and manual API + browser checks; see `docs/security.md` and `docs/upstream-api.md`.
- **Not run in CI:** WebMCP evaluation cases in `docs/webmcp/evals.json` require an external
  evaluation setup. There is no production hosting guarantee for this experiment.
- **Deferred:** Web Push and historical price tracking.
- See `docs/plan.md` for engineering notes, `docs/api.md` for the public API/MCP, and
  `docs/security.md` for security controls and CSP limitations (`'unsafe-inline'` scripts/styles for
  Start hydration/JSON-LD/inline styles).
