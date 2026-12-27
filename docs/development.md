# Development and configuration

Local setup, checks, configuration and the upstream proxy for reklama55. For deployment steps, see
[Deploying your own copy](./deployment.md).

## Local development

```bash
bun install
bun run dev        # Vite + workerd, port 3000 (Vite picks the next free port)
```

Local development calls Reklama5 directly (`UPSTREAM_TRANSPORT=direct`) via an ignored `.dev.vars`.
Copy `.dev.vars.example` to `.dev.vars` if you need to recreate it. No Docker is needed for dev or
preview: `wrangler.jsonc` sets `dev.enable_containers: false`, so Vite skips building/starting the
upstream proxy container. Docker is only used when deploying the proxy container image.

## Checks and builds

```bash
bun run check      # oxfmt --check + oxlint type-aware (tsrs-lint) + tsrs --noEmit --fast
bun run typecheck:official  # official TypeScript parity check
bun test           # Bun test + React Testing Library + happy-dom (+ Python proxy allowlist tests)
bun run build      # Vite production build + scripts/build-sw.mjs (injects precache + revision into dist/client/sw.js)
bun run check:client-secrets  # scan dist/client for server secrets/internal upstream endpoints
bun run preview    # preview the built Worker
bun run smoke:deploy          # post-deploy smoke checks (SITE_URL=https://your-demo.example)
bun run db:migrate:local   # apply D1 session, alert and sitemap migrations locally
```

## Configuration

- **Public site origin:** set `VITE_SITE_URL` at build time (a public HTTPS origin). It is used for
  canonical links, Open Graph/Twitter URLs, JSON-LD, OpenAPI `servers` and discovery output; without
  it local/dev builds use the reserved placeholder `https://reklama55.example`. Deploy builds are
  guarded by `scripts/check-site-url.mjs` and fail if the variable is missing or a placeholder;
  the sitemap index, both child sitemaps and `/robots.txt` use the incoming request origin.
- **IndexNow:** leave `INDEXNOW_KEY` unset locally. See [deployment](./deployment.md#optional-indexnow)
  for optional production verification and notifications.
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
  `1`) in addition to `OPENCODE_API_KEY`; the default MCP surface exposes ten read-only tools
  (including `get_ad_images`, whose server-side photo fetching uses `AGENT_RATE_LIMITER` under a
  dedicated fail-closed `agent:images:<ip>` scope).

Alert email delivery uses the additional `ALERT_FROM` and `ALERT_SITE_URL` secrets described in
[Listing alerts](./listing-alerts.md).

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
[Reklama5 API integration notes](./upstream-api.md) for integration details and
[Security posture](./security.md) for transport and security controls.
