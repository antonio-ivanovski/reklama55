# Security posture (reklama55)

This document describes the security controls implemented in the Worker and the known gaps.
It matches the code in `src/server.ts`, `src/server/security.server.ts`,
`src/server/api/app.ts`, `src/server/upstream/`, `containers/upstream-proxy/server.py`, and
`wrangler.jsonc`.

## Scope and threat model

- **Public read surfaces + same-origin account BFF.** The site and the `/api/v1/*`, `/mcp`,
  discovery-doc, and sitemap endpoints serve normalized public classifieds data and remain
  read-only (no account or write operations are exposed there). Signed-in account features
  live behind the same-origin account BFF at `/api/v1/account/*`, which is excluded from wildcard
  CORS, uses `Cache-Control: no-store`, and requires the `__Host-r5_session` cookie plus CSRF
  checks for mutations. Unauthenticated visitors can still browse, save and compare locally.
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
  through the `REKLAMA5_PROXY` container with a shared token compared in constant time. The
  proxy and Worker client allowlist only `GET`/`POST` for `https://reklama5.mk/apiWeb/...` plus
  `POST` only for the exact image-upload URL `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no
  query), with a 10 MB request-body cap, 6 MB response cap, 20 s timeout and no redirects. Local
  dev uses `UPSTREAM_TRANSPORT=direct` in the ignored `.dev.vars` with the same URL/method
  rules in `src/server/upstream/client.server.ts`.
- **No password storage.** Passwords are forwarded once to Reklama5 over HTTPS during login,
  registration or password change and are never stored, logged or cached by reklama55. The
  upstream session token is encrypted at rest in D1; see “Accounts and writes” below.
- **Uploads.** The BFF accepts only `image/jpeg`, `image/png` and `image/webp` up to 6 MB,
  checks magic bytes before forwarding, uploads one file per request, and rejects non-image
  bodies. Upload response filenames must match the generated image-name pattern. Uploaded file
  names are validated before being included in `AddUpdateAd`.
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

## Accounts and writes (same-origin BFF)

Gate A (captured/verified Reklama5 auth/write protocol) is met; see `docs/upstream-api.md`.
The implementation is server-only in `src/server/api/account.ts`,
`src/server/services/account.server.ts`, `src/server/services/account-session.server.ts`,
`src/server/account-crypto.server.ts` and the typed client in `src/lib/account-client.ts`.

- **Session storage (D1 `DB`):** `migrations/0001_account_sessions.sql` creates `sessions`
  keyed by the SHA-256 hash of the session id. Rows hold `user_id`, `token_ciphertext`,
  timestamps and expiry (7 days, sliding renewal in the second half of the lifetime); raw
  session ids and plaintext upstream tokens are never stored in D1.
- **Token encryption:** AES-GCM (WebCrypto, random 12-byte IV per write, key import with
  encrypt/decrypt only). Key source: optional server-only `SESSION_ENCRYPTION_KEY` (base64url
  32-byte key or hashed strong secret); otherwise a domain-separated SHA-256 of the existing
  server-only `UPSTREAM_PROXY_TOKEN`. Rotating that secret invalidates all sessions (users
  sign in again); set `SESSION_ENCRYPTION_KEY` to decouple rotation. Failures throw
  `AccountConfigError` → 503 `ACCOUNTS_UNAVAILABLE`, never fall back to plaintext.
- **Cookie:** `__Host-r5_session=<43-char base64url>`; `Path=/; HttpOnly; Secure;
  SameSite=Lax; Max-Age=604800` (no `Domain`, host-only). Logout, session expiry and upstream
  401 clear it with `Max-Age=0`. Reading/renewing checks expiry and decrypts the token; D1
  errors/missing bindings fail closed for auth routes.
- **CSRF/origin:** every mutation (`POST`/`PUT`/`DELETE`) requires same-origin `Origin` (exact
  match with the request URL origin) **and** the custom `x-r5-csrf: 1` header; the client sends
  both (`credentials: 'same-origin'`). Missing/wrong origin or header → 403 `CSRF_REJECTED`.
  `GET` account reads rely on the host-only cookie plus `SameSite=Lax` and no-store responses.
- **Same-origin only:** `/api/v1/account/*` paths are excluded from wildcard CORS and from the
  public API bucket; no account data is served by `/api/v1/*` public endpoints, OpenAPI, `/mcp`
  or WebMCP page tools. Every account response is `Cache-Control: no-store` and
  `X-Content-Type-Options: nosniff`.
- **Rate limiting:** authenticated/write routes use the dedicated `AUTH_RATE_LIMITER` binding
  (12 requests / 60 s per IP **per scope key**): scopes `login`, `register`, `password`
  (forgot/resend/change), and `write` (everything else). GET account routes use the public
  `RATE_LIMITER` binding under the `account` bucket (120/60 s). `AUTH_RATE_LIMITER` binding
  errors fail closed (503 `ACCOUNTS_UNAVAILABLE`) rather than allowing unlimited auth attempts;
  a missing binding in local dev/tests allows requests. Logout is exempt from the auth limiter
  so users can always end a session, but still requires the CSRF/origin checks.
- **Upstream error handling:** business 403 JSON responses (wrong current password, duplicate
  email) are parsed normally, not mistaken for Cloudflare challenges; token failures return
  401 → session row deleted + cookie cleared + `SESSION_EXPIRED` without leaking upstream
  messages. Upstream 5xx/network errors map to sanitized 502/503 errors; logs contain only
  path/status/code, never query strings, form bodies, tokens, passwords or conversation text.
- **Registered routes:** auth/session (`/login`, `/register`, `/forgot-password`,
  `/resend-verification`, `/logout`, `/me`), profile (`/profile`, `/password`), favorites and
  saved searches (`/favorites`, `/favorites/:adId`, `/saved-searches`,
  `/saved-searches/:id`), messages (`/messages`, `/messages/reply`,
  `/messages/:conversationId/read`, DELETE `/messages/:conversationId`), my ads and posting
  (`/ads`, `/ads/form?catId=`, `/ads/:id/edit`, POST `/ads`, PUT `/ads/:id`, DELETE
  `/ads/:id`, POST `/uploads`). The client uses `/post` and `/post/$adId` for the posting
  wizard; edit mode locks the title because upstream ignores `adTitle` updates.
- **Local saved sync:** login merges device favorites/saved searches with the account
  (canonical query dedupe), optimistic save/remove actions roll back on API failure, and the
  device store remains the offline source for saved items.
- **Out of scope (official links):** account deletion, premium subscriptions/payments and
  social OAuth; the UI links to reklama5.mk for these.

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

Public API surfaces and account routes use Cloudflare Workers Rate Limiting (`wrangler.jsonc`):

```jsonc
"ratelimits": [
  { "name": "RATE_LIMITER", "namespace_id": "1001", "simple": { "limit": 120, "period": 60 } },
  { "name": "AUTH_RATE_LIMITER", "namespace_id": "1002", "simple": { "limit": 12, "period": 60 } }
]
```

`wrangler.jsonc` is the source of truth; `worker-configuration.d.ts` is generated with
`bun run cf-typegen` and types `Env.RATE_LIMITER` and `Env.AUTH_RATE_LIMITER`.

| Surface | Binding / bucket | Key | Limit |
| --- | --- | --- | --- |
| `/api/v1` and public `/api/v1/*` (GET) | `RATE_LIMITER` / `api` | `rate:api:<cf-connecting-ip>` | 120 requests / 60 s per key |
| `/mcp` (POST and other methods) | `RATE_LIMITER` / `mcp` | `rate:mcp:<cf-connecting-ip>` | 120 requests / 60 s per key |
| Account GET routes (`/api/v1/account/*`) | `RATE_LIMITER` / `account` | `rate:account:<cf-connecting-ip>` | 120 requests / 60 s per key |
| Account login / register / password (mutations) | `AUTH_RATE_LIMITER` / scope | `auth:<scope>:<cf-connecting-ip>` | 12 requests / 60 s per scope (`login`, `register`, `password`) |
| Other account mutations (writes, uploads, logout exempt) | `AUTH_RATE_LIMITER` / `write` | `auth:write:<cf-connecting-ip>` | 12 requests / 60 s per key |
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
- **Public limiter:** missing binding (local dev/tests) allows requests; binding failure
  (the `limit()` call throws) fails open and logs `{ "message": "rate limit check failed", "error": "..." }`
  (no key/IP). Upstream work caps and response caching still bound abuse.
- **Auth limiter (`AUTH_RATE_LIMITER`):** missing binding in local dev/tests allows requests;
  binding failure or thrown errors fail **closed** with 503 `ACCOUNTS_UNAVAILABLE` so auth/write
  abuse is not enabled by a limiter outage. Exceeding the limit returns 429 `RATE_LIMITED`
  with `Retry-After: 60`. Logout (POST `/api/v1/account/logout`) is exempt from this limiter
  but still requires CSRF/origin checks.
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
  - Account BFF errors: `{ "message": "account upstream error", "path", "status", "errorCode" }`
    or `{ "message": "account service error", "path", "code", "status" }`; never tokens,
    passwords, form bodies, query strings, emails/phones or message contents. Session ids are
    only kept in the hashed lookup column.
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
grep -R -n -E "UPSTREAM_PROXY_TOKEN|PROXY_TOKEN|SESSION_ENCRYPTION_KEY|local-dev-proxy-token|reklama5\.mk/apiWeb|REKLAMA5_PROXY" dist/client || echo "clean"
```

Expected: no matches. Also keep `UPSTREAM_PROXY_TOKEN` / `PROXY_TOKEN` out of `wrangler.jsonc`
`vars` (use Wrangler secrets), never log request headers, and never embed secrets in Vite
`VITE_*` env vars. `src/server/*.server.ts` modules and `src/server/api/*` are server-only and
must not be imported from client code.

## CI/CD

`.github/workflows/ci.yml` runs `verify` (`bun run check`, `bun test`, `bun run build`) on pull
requests and pushes. On `main` (push or manual dispatch) it applies remote D1 migrations
(`wrangler d1 migrations apply reklama55-accounts --remote`) and then runs `deploy`
(`bun run deploy`) using repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit,
Containers: Edit, Account Settings: Read) and `CLOUDFLARE_ACCOUNT_ID`. `UPSTREAM_PROXY_TOKEN`
(and optional `SESSION_ENCRYPTION_KEY`) stay Cloudflare Worker secrets and are never stored in
GitHub. Never echo secrets in workflow steps/logs. Local dev needs no Docker
(`dev.enable_containers: false`); only deploy builds the container image. Apply local migrations
with `bun run db:migrate:local` before local dev account testing; the production D1 database is
`reklama55-accounts` (`database_id` in `wrangler.jsonc`).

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
- **Abuse spike:** the rate limiters are per-IP per-colo; if abuse exceeds it, temporarily raise
  the binding limit or add a WAF rule at the edge. Do not disable security headers.
- **Accounts/D1:** if login or account routes return 503, check the `DB` binding and apply
  pending migrations (`bun run db:migrate:local` locally, CI applies remote migrations before
  deploy). Rotating `UPSTREAM_PROXY_TOKEN` also invalidates encrypted sessions when no
  `SESSION_ENCRYPTION_KEY` is configured (expected: users sign in again). Never read tokens from
  logs; they are not logged. If a session cookie is suspected stolen, deleting its D1 row or
  calling logout invalidates it; upstream token remains invalidated by Reklama5 on next login.
- **Suspected XSS/content injection:** check the upstream sanitizer/normalizer and CSP reports;
  upstream text must remain plain text, and no raw upstream HTML may be rendered.

## Auth/write security checklist (implemented; keep for future changes)

- Gate A is met for the verified auth/write protocol; still never invent a local credential
  store or fake account system, and keep passwords out of D1/localStorage/logs.
- Account mutations use dedicated rate-limit scopes under `AUTH_RATE_LIMITER` with fail-closed
  behaviour on limiter errors; GET account routes use the public limiter under `account`.
- Every cookie-authenticated mutation requires both same-origin `Origin` and `x-r5-csrf: 1`;
  keep CSRF checks server-side even though CSP `form-action 'self'` blocks cross-origin forms.
- Session cookies stay `HttpOnly; Secure; SameSite=Lax` host-only (`__Host-` prefix); tokens are
  AES-GCM encrypted in D1 and never exposed to client JS, responses, logs or HTML.
- Move CSP toward nonces/hashes if any user/upstream-derived HTML rendering is introduced; all
  upstream/account text stays sanitized/plain text.
- Keep uploads restricted to JPEG/PNG/WebP ≤6 MB with magic-byte checks and the exact proxy
  allowlist (`POST m.reklama5.mk/PlaceAd/apiUploadFiles`); review before widening.
- Document new upstream endpoints/shapes in `docs/upstream-api.md` and keep public API/MCP
  read-only (no account data/PII).

## Dependency and update notes

- Runtime is pinned to current Wrangler/TanStack Start/Vite versions in `package.json`; keep the
  Wrangler compatibility date current and rerun `bun run cf-typegen` after binding or config
  changes (`wrangler.jsonc` is authoritative).
- Security-relevant dependencies: Hono (routing/middleware), Zod (validation), TanStack Start
  (SSR). Review Dependabot/advisory updates before deploying and rerun `bun run check` +
  `bun test` + `bun run build`.
- The upstream proxy container has no third-party Python dependencies, minimizing supply-chain
  surface.
