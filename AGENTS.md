# reklama55 agent guide

Modern classifieds web app for North Macedonia built entirely on the Reklama5 mobile API. TanStack Start + React 19 on Cloudflare Workers, Bun, Oxlint/Oxfmt, tsrs, Zod 4, Hono. Macedonian default UI, English secondary.

Read `docs/plan.md` (complete v1 plan + tasks), `docs/spec.md`, `docs/upstream-api.md`, `docs/design.md`, and `docs/skills.md` before changing architecture, API, design, or agent tooling.

## Commands

```bash
bun install
bun run dev            # Vite + Cloudflare workerd on :3000
bun run build          # production build
bun run preview        # preview built Worker
bun run lint           # oxlint --type-aware --type-check (tsrs-lint)
bun run typecheck      # tsrs --noEmit --fast
bun run typecheck:official  # official tsc parity check
bun run format         # oxfmt write
bun run format:check   # oxfmt check
bun run check          # format:check + lint + typecheck
bun test               # Bun test + RTL (minimal, happy-path + regressions)
bun run cf-typegen     # wrangler types -> worker-configuration.d.ts (rerun after binding/config changes)
bun run deploy         # build + Docker image + wrangler deploy (only when asked)
```

Use Bun for all package operations. Do not add Playwright or browser E2E suites in v1. Do not add cron/background jobs in v1.

## Architecture map

- `src/routes/` — TanStack Start file routes. Generated `src/routeTree.gen.ts` is not hand-edited.
- `src/components/` — design-system and feature components.
- `src/features/` — client feature logic.
- `src/lib/` — shared pure TypeScript: domain types, schemas, formatting, i18n, query parsing, URL helpers.
- `src/server/` — server-only upstream client, normalizers, services, API/auth/agent backends, and the `Reklama5ProxyContainer` Durable Object. Never import server modules from client code.
- `src/server.ts` — custom Worker entry (exported Durable Object + Start handler).
- `containers/upstream-proxy/` — Python HTTP/1.1 allowlisted upstream proxy container (no third-party deps).
- `src/styles.css` — Tailwind v4 entry and design tokens.
- `docs/` — `plan.md` (complete v1 build plan/tasks), spec, upstream API notes, design direction, skills definitions.
- `.agents/skills/` — project-local skills; start with `docs/skills.md`.

## Hard rules

- **Upstream:** all Reklama5 calls go through `src/server/upstream`. Production Worker edge fetch is challenged by Reklama5, so production routes through the `REKLAMA5_PROXY` container binding (`UPSTREAM_TRANSPORT=proxy`); local dev sets `UPSTREAM_TRANSPORT=direct` in ignored `.dev.vars`. Never expose the container or proxy token publicly; keep the URL allowlist to `https://reklama5.mk/apiWeb/...`. Validate raw responses with tolerant Zod schemas and never build a full-catalog crawler.
- **Untrusted content:** strip HTML from upstream titles/subtitles, sanitize descriptions, allowlist image/video hosts. Never inject raw upstream HTML.
- **Secrets and auth:** server-only. Never expose upstream tokens or passwords to the client or logs. Account writes require captured, verified upstream protocol; never invent a local credential store.
- **Workers:** keep compatibility date current, use platform bindings rather than REST calls, use WebCrypto randomness, no module-level mutable request state, await or `ctx.waitUntil()` background work, structured logs. Observability logs + traces are enabled in `wrangler.jsonc`.
- **Types/lint:** strict TypeScript checked by `tsrs`; Oxlint type-aware; Oxfmt handles formatting/imports/Tailwind classes. Do not disable rules broadly; use narrow justified suppressions.
- **Design:** follow `docs/design.md`. No generic template look; preserve semantic tokens and accessible primitives. Consult `.agents/skills/web-design-guidelines/references/command.md` before finishing UI slices.
- **WebMCP:** use `.agents/skills/build-webmcp-tools` rules (documented in `docs/skills.md`). React tools use `useWebMCP`; annotations only when true; outputs ≤1,500 chars; await UI sync; errors as structured results. Design tools before coding schemas.
- **Testing:** minimal `bun test` + RTL tests for happy paths and regressions. No Playwright, no exhaustive test matrices.
- **Search rows & filters:** full plan in `docs/plan.md` sections 1–2. Rows are the default results view (`view=rows`, optional `view=grid`); rows include gallery (low-res first, lazy full-res, inline/lightbox gallery), rich spec pills, and a description excerpt. Filters are schema-driven per category with 4-level category cascade, range pairs, searchable comboboxes, and parent-value dependencies (brand → model); category changes clear `f*` filters; never invent facet counts or merge unrelated child schemas.

## Current v1 scope changes

- Accounts/writes are in v1, gated on capturing the app's auth/write protocol with a test account.
- No Worker Cron Triggers, no background alert checks/price snapshots, and Web Push alerts are deferred to v2.
- PWA/offline saved, compare/collections, price context, smart bilingual search, agent playground remain in v1.

## Conventions

- Imports use `#/` (alias for `src/`). Server-only files end in `.server.ts` when they must never reach the client bundle.
- Prefer small pure functions in `src/lib` with focused tests; server services orchestrate upstream + normalization.
- Keep upstream raw schemas separate from domain models; UI consumes normalized models only.
- Query keys use factories and include every variable. Use TanStack Query for client-side server state; loaders for SSR-critical data.
- Update `docs/upstream-api.md` whenever a new upstream endpoint/shape is discovered.
- Never commit or deploy unless the user asks. Leave changes uncommitted for review.
