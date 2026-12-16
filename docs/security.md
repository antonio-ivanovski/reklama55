# Security posture (reklama55)

This document describes the security controls implemented in the Worker and the known gaps.
It matches the code in `src/server.ts`, `src/server/security.server.ts`,
`src/server/api/app.ts`, `src/server/upstream/`, `containers/upstream-proxy/server.py`, and
`wrangler.jsonc`.

## Scope and threat model

- **Public, read-only surfaces.** The site and the `/api/v1/*`, `/mcp`, discovery-doc, and
  sitemap endpoints serve normalized public classifieds data. There are no accounts, writes,
  sessions, cookies, or credentials collected in this version, so there is no auth boundary to
  bypass yet.
- **Untrusted upstream content.** Reklama5 listing titles, descriptions, category names, specs,
  and image URLs are treated as hostile input:
  - Titles/subtitles are stripped of HTML; descriptions are sanitized to plain text/excerpts.
  - Raw upstream HTML is never injected into pages; JSON-LD is serialized by
    `src/components/JsonLd.tsx` with `<` escaping before rendering.
  - Image URLs are allowlisted to `reklama5.mk` and `r5.mk` (including subdomains) in
    `src/server/upstream/normalize.ts`; everything else is dropped.
  - Video URLs (`videoUrl`) are allowlisted to `reklama5.mk`, `r5.mk`, `youtube.com`, `youtu.be`,
    `youtube-nocookie.com`, and `vimeo.com` (exact host or subdomain), normalized to `https`
    (`http://` and protocol-relative URLs upgraded), and rejected if they carry credentials or
    whitespace. Everything else is dropped.
  - Seller `website` values are not host-allowlisted (they are the seller's own site) but are
    normalized to `https` with `URL` validation: only `http`/`https`, `http://` upgraded to
    `https://`, credentials/whitespace/invalid URLs rejected, otherwise `null`. Never render it
    without safe URL handling (no `javascript:`/other schemes can pass).
  - Outbound links to Reklama5 are treated as external; the site does not proxy or embed
    arbitrary third-party origins.
- **No crawler / no full catalog.** Handlers cap work per request (page ≤500, similar ≤12 REST /
  ≤6 MCP, row enrichments ≤8 ids, MCP body ≤64 KB) and only call known upstream endpoints.
- **Secrets are server-only.** `UPSTREAM_PROXY_TOKEN` (and the container's `PROXY_TOKEN`) are
  Worker/container secrets, never exposed to the client bundle, API responses, or logs. Upstream
  error logs include only error code/status/path, never URLs, headers, or tokens.
- **Upstream transport.** All Reklama5 calls go through `src/server/upstream`; production runs
  through the `REKLAMA5_PROXY` container, which only forwards `https://reklama5.mk/apiWeb/...`
  with a shared token compared in constant time. Local dev uses `UPSTREAM_TRANSPORT=direct` in
  the ignored `.dev.vars`. Uploads (`m.reklama5.mk`) are not allowlisted and must stay
  disallowed until the account/write protocol is captured and reviewed.
- **No credentials store.** No auth/password store exists; do not add one before the upstream
  protocol is verified.
- **Seller contact policy.** Seller `phone`, `email`, and `website` are treated as contact PII and
  are never returned by the public API or MCP. REST `GET /api/v1/ads/{id}` strips them in
  `toPublicAdDetail` (`src/server/api/app.ts`) and serves only seller identity fields (`id`,
  `name`, `city`, `municipality`, `isVerified`, `isPremium`, `isCompany`, `logoUrl`; OpenAPI
  `PublicSeller`); MCP `get_ad` returns only the seller display name. The web UI may reveal
  contact details on the detail page, but they are not cached in API/MCP responses.
- **Fail closed on filter schema errors.** `getFilterSchema`
  (`src/server/services/filters.server.ts`) returns and caches an empty schema only when the
  upstream explicitly reports a category without filters (`errorCode` 1 or 404) or the category
  id is invalid/absent. Real upstream failures propagate (no catch-to-empty): REST
  `/api/v1/search` and `/api/v1/filters` map them to sanitized `502`/`503` JSON errors, and
  WebMCP tools surface retryable `FILTERS_UNAVAILABLE`/`SEARCH_UNAVAILABLE` errors instead of
  silently running unfiltered searches.

## Response headers

`src/server.ts` wraps every Worker response (Start HTML pages and Hono API responses alike) with
`finalizeWorkerResponse` from `src/server/security.server.ts`. It clones the response preserving
body/status/existing headers (Content-Type, Cache-Control, etc.), sets the security headers, and
adds `X-Request-Id`. Hono also sets `X-Content-Type-Options: nosniff` on API responses.

| Header | Production (HTTPS, non-local) | Local dev (`http://localhost`, etc.) |
| --- | --- | --- |
| `Content-Security-Policy` (HTML) | `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://reklama5.mk; img-src 'self' data: https://reklama5.mk https://*.reklama5.mk https://r5.mk https://*.r5.mk; font-src 'self'; manifest-src 'self'; worker-src 'self'; media-src 'self' https://reklama5.mk https://*.reklama5.mk; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; upgrade-insecure-requests` | Same, except `script-src 'self' 'unsafe-inline' 'unsafe-eval'`, `connect-src 'self' ws: wss:`, and no `upgrade-insecure-requests` |
| `Content-Security-Policy` (non-HTML: JSON, text, XML) | `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'` | Same |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Not sent |
| `X-Content-Type-Options` | `nosniff` | `nosniff` |
| `X-Frame-Options` | `DENY` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | Same |
| `Cross-Origin-Opener-Policy` | `same-origin` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` | `same-origin` |
| `X-Request-Id` | Per-request UUID | Per-request UUID |

Notes:

- "Production" is derived per request from the URL: HTTPS and a non-local hostname. Local
  hostnames (`localhost`, `*.localhost`, `127.0.0.1`, `::1`) are always treated as dev, and HSTS
  is never sent over plain HTTP.
- COEP is intentionally not enabled; it would require CORP headers on cross-origin Reklama5
  images, which we do not control.
- `Cross-Origin-Resource-Policy: same-origin` only governs other sites embedding *our* responses;
  our pages still load allowlisted Reklama5 images cross-origin.
- CSP is not applied to Hono responses at the Hono layer; it is added uniformly by the Worker
  wrapper in `src/server.ts` (and the pure helpers are unit-tested in `test/security.test.ts`).

### CSP rationale and limitations

- **`script-src 'unsafe-inline'`** is required because TanStack Start emits inline hydration
  scripts and pages include inline `<script type="application/ld+json">` JSON-LD blocks. We
  accept this risk for v1 (no user-generated HTML reaches pages; upstream text is sanitized).
  Future hardening: per-request nonces or hashes threaded through Start's script rendering and
  `JsonLd`, with CSP generated per response.
- **`style-src 'unsafe-inline'`** is required for React inline `style` attributes (e.g. spec
  pill color swatches in `SpecPills`) and Tailwind/runtime style usage.
- **`'unsafe-eval'` and `ws: wss:`** are only added for local/dev requests so Vite HMR and dev
  transforms keep working; production CSP does not include `unsafe-eval`.
- **Image/media allowlist** mirrors `ALLOWED_IMAGE_HOSTS` (`reklama5.mk`, `r5.mk` and
  subdomains). If a new image/CDN host is added upstream, update both the normalizer allowlist
  and the CSP (`img-src`/`media-src`) together. Video URLs allow additional external hosts
  (`youtube.com`, `youtu.be`, `youtube-nocookie.com`, `vimeo.com`) in the normalizer, but the site
  does not currently embed third-party media under `media-src`; if it ever does, update the CSP
  deliberately.
- **`form-action`** allows `'self'` and `https://reklama5.mk` (outbound links/forms to the
  source site); `frame-ancestors 'none'` and `X-Frame-Options: DENY` block clickjacking.
- **`worker-src 'self'`** allows the same-origin service worker at `/sw.js`.
- **`connect-src 'self'`** covers TanStack Start server-function calls (same origin).

## Rate limiting

Public API surfaces use Cloudflare Workers Rate Limiting (`wrangler.jsonc`):

```jsonc
"ratelimits": [
  { "name": "RATE_LIMITER", "namespace_id": "1001", "simple": { "limit": 120, "period": 60 } }
]
```

`wrangler.jsonc` is the source of truth; `worker-configuration.d.ts` is generated with
`bun run cf-typegen` and types `Env.RATE_LIMITER`.

| Surface | Bucket | Key | Limit |
| --- | --- | --- | --- |
| `/api/v1` and `/api/v1/*` (GET) | `api` | `rate:api:<cf-connecting-ip>` | 120 requests / 60 s per key |
| `/mcp` (POST and other methods) | `mcp` | `rate:mcp:<cf-connecting-ip>` | 120 requests / 60 s per key |
| `/openapi.json`, `/api/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml` | — | not limited | — |
| Static site pages and assets | — | not limited by this binding | — |

- Both buckets share the single binding's 120/60 policy; because keys are suffixed by bucket, an
  IP gets 120/min on REST and 120/min on MCP independently. OPTIONS preflight requests are
  exempt so browser CORS preflights are not consumed by the limiter.
- Client IP comes from the `cf-connecting-ip` header (set by Cloudflare's edge). When absent
  (local dev/tests) the key falls back to `rate:<bucket>:local`, and the key's IP part is capped
  at 64 characters.
- Rejected requests return HTTP 429:

  ```json
  { "error": { "code": "RATE_LIMITED", "message": "Too many requests. Retry shortly.", "retryable": true } }
  ```

  with `Retry-After: 60`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and CORS
  headers on CORS-enabled paths.
- **Missing binding** (local dev/tests or an environment without the binding) allows requests.
- **Binding failure** (the `limit()` call throws) fails open: the request is allowed and a
  structured `{ "message": "rate limit check failed", "error": "..." }` line is logged. This is
  acceptable for public read-only endpoints; upstream work caps and response caching still
  bound abuse. If writes/auth are added later, revisit fail-open on those routes.
- The binding is per-colo and approximate (Cloudflare's simple limiter), not a global quota.

## Request IDs and structured logging

- `src/server.ts` generates a UUID per request (`crypto.randomUUID()`), returns it as
  `X-Request-Id` on every response, and reuses it in error logs.
- Logging is structured JSON via `console.error` so Workers Observability (logs + traces, see
  `wrangler.jsonc`) can index fields:
  - Worker-level failures (thrown handler or response status ≥ 500):
    `{ "message": "request failed", "requestId", "method", "path", "status", "durationMs", "error"? }`.
    `path` is `url.pathname` only — **no query strings**, headers, cookies, request bodies, or
    client IPs are logged.
  - API errors (`src/server/api/errors.ts`): `{ "message": "api upstream error", "path", "code", "status" }`
    or `{ "message": "api unexpected error", "path", "error" }`; never upstream URLs/tokens.
  - MCP errors (`src/server/api/mcp.ts`): method/tool name and generic error message only; no
    tool arguments or upstream payloads.
  - Rate limiter failures: `{ "message": "rate limit check failed", "error" }` (no key/IP).
- Incoming client-supplied request IDs are ignored; we always generate our own and do not
  reflect request headers in responses.
- Uncaught exceptions are caught in `src/server.ts` and converted to a generic 500 (JSON error
  body for API paths, plain text for pages) with `Cache-Control: no-store`.

## Service worker caching boundaries

`public/sw.template.js` (built into `dist/client/sw.js`) explicitly bypasses caching for `/api`,
`/api/*`, `/_serverFn*`, `/cdn-cgi/*`, and `/__*` URLs, and only caches same-origin static assets
and HTML route shells. API responses, MCP, discovery docs, and server-function RPCs are never
stored in Cache Storage.

## Secret and bundle checks

Before release, verify the client bundle contains no server secrets or internal upstream URLs:

```bash
bun run build
grep -R -n -E "UPSTREAM_PROXY_TOKEN|PROXY_TOKEN|local-dev-proxy-token|reklama5\.mk/apiWeb|REKLAMA5_PROXY" dist/client || echo "clean"
```

Expected: no matches. Also keep `UPSTREAM_PROXY_TOKEN` / `PROXY_TOKEN` out of `wrangler.jsonc`
`vars` (use Wrangler secrets), never log request headers, and never embed secrets in Vite
`VITE_*` env vars. `src/server/*.server.ts` modules and `src/server/api/*` are server-only and
must not be imported from client code.

## CI/CD

`.github/workflows/ci.yml` runs `verify` (`bun run check`, `bun test`, `bun run build`) on pull
requests and pushes. On `main` (push or manual dispatch) it then runs `deploy` (`bun run deploy`)
using repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit, Containers: Edit, Account
Settings: Read) and `CLOUDFLARE_ACCOUNT_ID`. `UPSTREAM_PROXY_TOKEN` stays a Cloudflare Worker
secret and is never stored in GitHub. Never echo secrets in workflow steps/logs. Local dev needs
no Docker (`dev.enable_containers: false`); only deploy builds the container image.

## Incident / operations runbook (basics)

- **Deploy:** merge to `main` (or run the CI/CD workflow manually on `main`) after `verify` passes; inspect the `Deploy` job, then verify `/api/v1/meta` and a search request. Manual local `bun run deploy` still works but needs Docker for the proxy image.
- **Rotate upstream proxy token:** generate a new random token, update the Worker secret
  (`wrangler secret put UPSTREAM_PROXY_TOKEN`) and the container secret (`PROXY_TOKEN`) together,
  redeploy, and verify `/api/v1/meta` plus a search request. A mismatch surfaces as upstream
  proxy auth failures (503/`UPSTREAM_UNAVAILABLE`), not leaked tokens.
- **Check live errors:** use Workers Logs / `wrangler tail` filtered by `message: "request failed"`
  or `"api upstream error"`, correlated with the `X-Request-Id` response header. Logs contain no
  tokens or query strings.
- **Container status:** inspect the `reklama55-upstream-proxy` container health/logs; restart or
  redeploy if it is unhealthy. The proxy only allows `https://reklama5.mk/apiWeb/...`.
- **Abuse spike:** the rate limiter is per-IP per-colo; if abuse exceeds it, temporarily raise
  the binding limit or add a WAF rule at the edge. Do not disable security headers.
- **Suspected XSS/content injection:** check the upstream sanitizer/normalizer and CSP reports;
  upstream text must remain plain text, and no raw upstream HTML may be rendered.

## Checklist before adding auth / writes

- Capture and verify the upstream write/auth protocol first; never invent a local credential
  store or fake account system.
- Re-evaluate rate limiting for write routes: use dedicated keys (per-account and per-IP),
  stricter limits, and fail-closed or conservative behavior on limiter failure.
- Require CSRF protection (SameSite cookies or double-submit tokens) and Origin checks on
  state-changing endpoints; `form-action 'self'` in CSP already blocks cross-origin form posts,
  but API CSRF must be enforced server-side.
- Keep session cookies `HttpOnly; Secure; SameSite=Lax/Strict`; never expose tokens to client JS
  or logs; return `Cache-Control: no-store` on authenticated responses.
- Move CSP toward nonces/hashes if any user/upstream-derived HTML rendering is introduced.
- Add auth-specific audit logging (without passwords/tokens) and secret rotation procedures.
- Review the upstream allowlist (including any upload hosts such as `m.reklama5.mk`) before
  enabling image uploads, and document new endpoints in `docs/upstream-api.md`.

## Dependency and update notes

- Runtime is pinned to current Wrangler/TanStack Start/Vite versions in `package.json`; keep the
  Wrangler compatibility date current and rerun `bun run cf-typegen` after binding or config
  changes (`wrangler.jsonc` is authoritative).
- Security-relevant dependencies: Hono (routing/middleware), Zod (validation), TanStack Start
  (SSR). Review Dependabot/advisory updates before deploying and rerun `bun run check` +
  `bun test` + `bun run build`.
- The upstream proxy container has no third-party Python dependencies, minimizing supply-chain
  surface.
