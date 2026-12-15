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
- **Accounts and writes in v1** via BFF, pending Phase 0 protocol discovery: login, register, forgot password, logout, favorites, saved searches, messages, my ads, create/edit/delete ad, profile basics.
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

- Home: bold display headline, search strip with category and city segments, poster-like category tiles, promoted/featured strip (labeled), recently added listings, live ad count.
- Search: URL-driven state (`q`, `cat`, `city`, `priceFrom`, `priceTo`, property filters, `sort`, `page`); 45 results/page; filter rail on desktop, sheet/chips on mobile; promoted ads separated into a labeled strip; organic results paginated; price ascending option; zero-result recovery.
- Category hubs: SEO landing pages built from taxonomy (`/{locale}/c/{categorySlug}`), city variants later.
- Ad detail: gallery, price + discount, title, location, date, specs, sanitized description, seller card with reveal contact, share, save, compare, source link, similar ads, price context.
- Compare, Saved (Ads / Searches / Collections), Account (messages, my ads, profile, login/register/reset), Post ad wizard.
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
- Promoted ads flagged by API are shown in a labeled promoted strip; organic results keep upstream order; price ascending (`SortByPrice=1`) is supported.
- Price context uses comparable searches (category/brand/model/year where available) sampled through price-sorted pages, cached; disclose comparable fields, sample size, and estimate caveat.

## Accounts, writes, security

- Gate 0: capture auth/write protocol from APK traffic using a test account; document in `docs/upstream-api.md`. If credentials cannot be verified upstream, never collect/store them locally; link out instead.
- BFF session model: browser ↔ Worker only; upstream token encrypted at rest with AES-GCM, stored in D1 sessions keyed by hashed random session ID; `__Host-r5_session` cookie with `HttpOnly; Secure; SameSite=Lax; Path=/`; CSRF origin/header check on mutations; login/register rate limits; no tokens/passwords in logs.
- Write tiers: W1 identity; W2 favorites + saved searches sync with local merge; W3 messaging; W4 my ads + create/edit/delete + photo upload; W5 profile basics + password change.
- Dynamic ad form uses upstream `GetPlaceAdForm?catId=`; drafts autosave locally; preview before publish; double-submit protection.
- User content is untrusted: sanitize descriptions, strip HTML from titles/subtitles, allowlist image/video hosts, no raw HTML injection.

## Agent layer (WebMCP)

Follows `.agents/skills/build-webmcp-tools` and the December 2026 spec:

- React: `useWebMCP` from `use-webmcp-tool`; feature-detect `document.modelContext`; no reliance on removed `navigator.modelContext`.
- Tools update visible UI using shared services. Budgets: names ≤30 chars, parameter descriptions ≤150, tool description ≤500, output ≤1,500 chars paginated.
- Annotations only when true; UGC outputs use `untrustedContentHint: true`; navigation tools omit `readOnlyHint`; irreversible actions require `consequentialHint` plus UI confirmation.
- Structured `{ error, code, retryable }` for native tool failures. Await UI state before returning. `waitForToolsUntil` when registration is async.
- v1 tools (page-scoped): `search_ads`, `open_ad`, `get_filter_options`, `compare_ads`, `get_current_ad`, `reveal_seller_contact`, saved list/toggle/run, account reads, and `initiate_*` staged writes (draft ad/message/delete) that never commit without a user click.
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
