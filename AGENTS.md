# reklama55 agent guide

Modern classifieds web app for North Macedonia built entirely on the Reklama5 mobile API. TanStack Start + React 19 on Cloudflare Workers, Bun, Oxlint/Oxfmt, tsrs, Zod 4, Hono. Macedonian default UI, English secondary.

Read `docs/plan.md` (complete v1 plan + tasks + current state), `docs/spec.md`, `docs/upstream-api.md`, `docs/design.md`, `docs/skills.md`, `docs/api.md`, `docs/security.md`, and `docs/agent-tools.md` before changing architecture, API, design, security, or agent tooling.

## Commands

```bash
bun install
bun run dev            # Vite + workerd on :3000 (next free port if busy), no Docker
bun run build          # vite build + scripts/build-sw.mjs (injects precache list into dist/client/sw.js)
bun run preview        # preview built Worker (no Docker)
bun run lint           # oxlint --type-aware --type-check (tsrs-lint)
bun run typecheck      # tsrs --noEmit --fast
bun run typecheck:official  # official tsc parity check
bun run format         # oxfmt write
bun run format:check   # oxfmt check
bun run check          # format:check + lint + typecheck
bun test               # Bun test + RTL (minimal, happy-path + regressions)
bun run cf-typegen     # wrangler types -> worker-configuration.d.ts (rerun after binding/config changes)
bun run deploy         # build + wrangler deploy (Docker builds the proxy image; run by CI on main; only when asked)
```

CI/CD (`.github/workflows/ci.yml`): PRs run `verify` (`bun run check`, `bun test`, `bun run build`); pushes to `main` and manual dispatch on `main` then run `deploy` (`bun run deploy` with `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` secrets). Local dev/preview need no Docker (`dev.enable_containers: false` in `wrangler.jsonc`).

Use Bun for all package operations. Do not add Playwright or browser E2E suites in v1. Do not add cron/background jobs in v1.

## Architecture map

- `src/routes/` — TanStack Start file routes (`$locale.index`, `search`, `ad.$adId`, `saved`, `compare`, `agent`, `account`). Generated `src/routeTree.gen.ts` is not hand-edited.
- `src/components/` — design-system and feature components (`SiteHeader`/`SiteFooter` shell, `ListingRow`, `RowGallery`, `SpecPills`, `FilterForm`/`FilterSheet`, `BrowseRail`, `CategoryIcon`, `CategoryVisual`, `BrandLogo`, `AllCategoriesGrid`, `CurrencyToggle`, `PriceContextCard`, `FilterIcon`, `BrandMark`, `AdActions`, `CompareTray`, `SaveSearchButton`, `PwaControls`, `JsonLd`).
- `src/features/` — client feature logic: `ads`, `search`, `home`, `saved`, `compare`, `agent` (page components, tool mount components, `agent/tools/*`).
- `src/lib/` — shared pure TypeScript: domain types/schemas, formatting, i18n, query parsing, URL helpers, `filters.ts`, `spec-presentation.ts`, `seo.ts`, `capabilities.ts`, `local-store.ts` + `use-local-store.ts`, and `agent/` (`define-tool.ts`, `format.ts`, `use-agent-tool.ts`, `webmcp-env.ts`).
- `src/server/` — server-only upstream client, normalizers, services (`ads`, `filters`, `search`, `home`, `taxonomy`), `api/` Hono app (REST `/api/v1/*`, OpenAPI, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only `/mcp`), `security.server.ts` (security headers, rate-limit helpers), and the `Reklama5ProxyContainer` Durable Object. Never import server modules from client code.
- `src/server.ts` — custom Worker entry: routes API/discovery/MCP paths to Hono, pages to Start, wraps responses with security headers + `X-Request-Id`, structured 500 logs, exports Durable Object.
- `public/` — `manifest.webmanifest`, PNG/SVG app icons in `icons/`, custom category illustrations in `illustrations/categories/`, car body silhouettes in `illustrations/body-types/`, monochrome brand marks in `logos/brands/`, `offline.html`, `sw.template.js`; `scripts/build-sw.mjs` generates `dist/client/sw.js`.
- `containers/upstream-proxy/` — Python HTTP/1.1 allowlisted upstream proxy container (no third-party deps).
- `src/styles.css` — Tailwind v4 entry and design tokens.
- `docs/` — `plan.md` (v1 build plan/tasks/current state), `spec.md`, `design.md`, `skills.md`, `upstream-api.md`, `api.md`, `security.md`, `agent-tools.md`, `webmcp/` (`schema.json`, `evals.json`).
- `.agents/skills/` — project-local skills; start with `docs/skills.md`.

## Hard rules

- **Upstream:** all Reklama5 calls go through `src/server/upstream`. Production Worker edge fetch is challenged by Reklama5, so production routes through the `REKLAMA5_PROXY` container binding (`UPSTREAM_TRANSPORT=proxy`); local dev sets `UPSTREAM_TRANSPORT=direct` in ignored `.dev.vars`. Never expose the container or proxy token publicly; keep the URL allowlist to `https://reklama5.mk/apiWeb/...`. Validate raw responses with tolerant Zod schemas and never build a full-catalog crawler.
- **Untrusted content:** strip HTML from upstream titles/subtitles, sanitize descriptions, allowlist image/video hosts. Never inject raw upstream HTML.
- **Secrets and auth:** server-only. Never expose upstream tokens or passwords to the client or logs. **Accounts gate:** never collect credentials, create auth/session stores, or add writes until Gate A (captured, verified upstream protocol in `docs/upstream-api.md`) is met; keep `ACCOUNTS_ENABLED`/`WRITES_ENABLED` false in `src/lib/capabilities.ts` and link to official Reklama5 instead. See `docs/security.md`.
- **Workers:** keep compatibility date current, use platform bindings rather than REST calls, use WebCrypto randomness, no module-level mutable request state, await or `ctx.waitUntil()` background work, structured logs. Observability logs + traces are enabled in `wrangler.jsonc`. Security headers/rate-limit helpers live in `src/server/security.server.ts`; public rate limiting uses the `RATE_LIMITER` binding (120/60s per IP, buckets `api` and `mcp`, fail-open without binding).
- **Types/lint:** strict TypeScript checked by `tsrs`; Oxlint type-aware; Oxfmt handles formatting/imports/Tailwind classes. Do not disable rules broadly; use narrow justified suppressions.
- **Design:** follow `docs/design.md`. No generic template look; preserve semantic tokens and accessible primitives. Consult `.agents/skills/web-design-guidelines/references/command.md` before finishing UI slices.
- **Iconography & logos:** use `lucide-react` for UI glyphs consistently (no emoji). Map categories through `CategoryVisual` + `getCategoryIllustrationSlug` (`src/components/CategoryVisual.tsx`, `src/lib/category-visuals.ts`), which renders self-hosted custom ink+tone SVG illustrations from `public/illustrations/categories/` (57 mapped category IDs: 26 top-level + key subcategories) and falls back to `CategoryIcon`/`categoryIconFor` for the long tail. Brand marks use `BrandLogo` + `brandLogoSlug` (`src/components/BrandLogo.tsx`, `src/lib/brand-logos.ts`): self-hosted monochrome SVGs in `public/logos/brands/` (Simple Icons, CC0; see `THIRD_PARTY_NOTICES.md`) rendered via CSS mask with `currentColor`, and a monogram fallback for unmatched brands; never fetch logos at runtime. Car body types use the 9 ink silhouettes in `public/illustrations/body-types/` via `bodyTypeIllustrationUrl`; color filters use `colorSwatchHex`. Filter controls use `filterIconFor` (`src/components/FilterIcon.tsx`), specs use `src/lib/spec-presentation.ts` + `SpecPills`/`SpecGrid`, and app branding uses `BrandMark`/`BrandGlyph` (`src/components/BrandMark.tsx`). Decorative icons are `aria-hidden`; icon-only buttons need `aria-label`; keep sizes in the 3.5–5 range with tinted tiles; seller logos fall back to initials; PWA/app icons live in `public/icons/` as real PNGs. New illustration/logo assets must keep the documented SVG constraints (no text/gradients/rasters, <4 KB, palette tokens) and every mapped slug needs its file.
- **WebMCP & agent tools:** rules and tool set live in `docs/agent-tools.md` + `docs/webmcp/schema.json` + `docs/webmcp/evals.json` (plus `.agents/skills/build-webmcp-tools`). Use the C2 primitives: `defineTool` (`src/lib/agent/define-tool.ts`) and `useAgentTool` (wraps `useWebMCP` from `use-webmcp-tool`); never call raw `registerTool` in React components. Annotations only when true, output ≤1,500 chars, await UI sync, errors as structured `{ error, code, retryable }` results. Feature-detect `document.modelContext`; no `navigator.modelContext`. Update docs/schema/evals when changing tools. Do not register account/write tools while Gate A is unmet. Eval suite is currently unrun (no LLM provider key) — documented decision.
- **Public API/MCP:** Hono surfaces live in `src/server/api/app.ts` (`/api/v1/*`, `/api/openapi.json`, `/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml`, read-only `/mcp`). Never expose PII/seller contact or writes in `/mcp`. Update `docs/api.md` + `src/server/api/openapi.ts` when endpoints/shapes change.
- **Local store:** all client persistence goes through `src/lib/local-store.ts` (IndexedDB + localStorage fallback, versioned/sanitized, cross-tab sync) and `useLocalStore` (`src/lib/use-local-store.ts`). Hydration must stay SSR-safe (server snapshot on SSR, hydrate client-only). Bump `STORAGE_VERSION` and sanitize on shape changes.
- **PWA:** `bun run build` runs `scripts/build-sw.mjs` to inject the precache list into `dist/client/sw.js` from `public/sw.template.js`; update the template for caching changes and bump cache versions when changing cache semantics. Never cache `/api/*`, `/_serverFn*`, serverFn/data requests, or cross-origin responses; only cache 200 HTML route shells and same-origin static assets.
- **SEO/JSON-LD:** build metadata/JSON-LD with `src/lib/seo.ts` and render via `src/components/JsonLd.tsx` (escaped serialization). Keep canonical/hreflang pairs valid, structured data truthful, and update `buildSitemapXml` when public routes/categories change.
- **Testing:** minimal `bun test` + RTL tests for happy paths and regressions. No Playwright, no exhaustive test matrices. Verify with `bun run check`, relevant `bun test`, and `bun run build` before finishing.
- **Search rows & filters:** full plan in `docs/plan.md` sections 1–2. Rows are the default results view (`view=rows`, optional `view=grid`, remembered in localStorage `reklama55:view`); rows include gallery (low-res first, lazy full-res, inline/lightbox gallery), rich spec pills, and a description excerpt (SSR first 6, lazy batches via `getRowEnrichments`). Filters are schema-driven per category with 4-level category cascade, range pairs, searchable comboboxes, and parent-value dependencies (brand → model); category changes clear `f*` filters; never invent facet counts or merge unrelated child schemas. Multi-select degrades to single-select (upstream ignores repeated/comma values); empty schemas are cached as empty.

## Current v1 scope changes

- Accounts/writes are in v1 but **blocked on Gate A** (pending protocol capture with a test account). Safe fallback only: `/account` gate page + official links; no auth, sessions, tokens, D1, or writes. Milestone D tasks stay unchecked in `docs/plan.md`.
- No Worker Cron Triggers, no background alert checks/price snapshots, and Web Push alerts are deferred to v2.
- Implemented in v1: smart bilingual search, filters + rows/galleries/specs/enrichment, visual enrichment (custom category illustrations, brand logo marks, body-type silhouettes, compact home tiles + all-categories grid, BrowseRail top-row category tabs with schema-driven hero quick filters, brand hubs `/{locale}/b/{slug}` and category hubs `/{locale}/c/{slug}`, search suggestions + zero-result recovery), listing facts (price/m², negotiable icon, new-today cues, video/report cues), ad-page price context, recently viewed/recent searches, €/MKD display toggle (pegged 61.5, `≈` markers), local saved/compare/collections/saved searches, PWA/offline shell, agent tools + `/agent` playground + `/api/v1` + `/mcp`, SEO/JSON-LD, security/rate limits.
- Still open / not implemented: WebMCP eval run (no provider key), deploy (E3, only when asked). QA/a11y pass (E1) is complete.

## Conventions

- Imports use `#/` (alias for `src/`). Server-only files end in `.server.ts` when they must never reach the client bundle.
- Prefer small pure functions in `src/lib` with focused tests; server services orchestrate upstream + normalization.
- Keep upstream raw schemas separate from domain models; UI consumes normalized models only.
- Query keys use factories and include every variable. Use TanStack Query for client-side server state; loaders for SSR-critical data.
- Update `docs/upstream-api.md` whenever a new upstream endpoint/shape is discovered; update `docs/api.md` + OpenAPI for public API changes.
- Never commit or deploy unless the user asks. Leave changes uncommitted for review.
