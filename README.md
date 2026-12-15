# reklama55

Modern classifieds web app for North Macedonia, built on the Reklama5 mobile API. React 19 + TanStack Start on Cloudflare Workers, Bun, Zod 4, Oxlint/Oxfmt and tsrs. Macedonian default UI, English secondary.

Live: https://reklama55.antonioivanovski.workers.dev

## Develop

```bash
bun install
bun run dev        # Vite + workerd, defaults to port 3000 (Vite picks the next free port)
```

Local dev calls Reklama5 directly (`UPSTREAM_TRANSPORT=direct`) via ignored `.dev.vars`. Copy `.dev.vars.example` if you need to recreate it.

```bash
bun run check      # oxfmt --check + oxlint type-aware (tsrs-lint) + tsrs --noEmit --fast
bun run typecheck:official  # official TypeScript parity check
bun test           # Bun test + React Testing Library + happy-dom
bun run build      # Vite production build
```

## Deploy

```bash
bun run cf-typegen # only after changing wrangler bindings/config
bun run deploy     # vite build + wrangler deploy (builds the proxy container image with Docker)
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
- `src/server.ts` — custom Worker entry exporting the Durable Object and delegating to the TanStack Start handler.

See `docs/upstream-api.md` for the full investigation and endpoint notes.

## Docs

- `docs/plan.md` — complete v1 plan: dynamic filters, row view/galleries/rich specs, saved/compare/PWA, WebMCP, accounts/writes, tasks and acceptance criteria.
- `docs/spec.md` — v1 product and implementation spec (accounts/writes in v1, gated on protocol capture; no cron/Web Push in v1; minimal RTL tests, no Playwright).
- `docs/design.md` — design direction and tokens.
- `docs/skills.md` — skills and non-negotiable rules.
- `docs/upstream-api.md` — verified Reklama5 endpoints and production findings.
- `AGENTS.md` — agent guide and repository rules.

## Status

Done: foundation/tooling, live MK/EN home, search with filters (category, city, price, sort, pagination), ad detail with gallery/seller/similar ads, deterministic bilingual smart search, production deployment with upstream proxy container.

Next: Milestone A in `docs/plan.md` — full schema-driven filters with 4-level category cascade, rows as the default view with rich specs/description excerpts, low-res→full-res gallery upgrades and lightbox; then saved/compare/PWA, WebMCP, accounts/writes.
