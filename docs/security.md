# Security posture

This document describes the security controls implemented in the Worker and the known gaps. It
matches the code in `src/server.ts`, `src/server/security.server.ts`, `src/server/api/app.ts`,
`src/server/upstream/`, `containers/upstream-proxy/server.py`, and `wrangler.jsonc`.

reklama55 is an independent, non-commercial experiment. It is not affiliated with, sponsored by,
or endorsed by Reklama5. See [`NOTICE.md`](../NOTICE.md) for attribution and thanks.

## Scope and threat model

- **Public read surfaces + same-origin account BFF.** The site and the `/api/v1/*`, `/mcp`,
  discovery-doc, sitemap and `/og/*` endpoints serve normalized public listings or generated
  Open Graph PNG cards and remain read-only (no account or write operations are exposed there).
  Signed-in account features live behind the same-origin account BFF at `/api/v1/account/*`,
  which is excluded from wildcard CORS, uses `Cache-Control: no-store`, and requires the
  `__Host-r5_session` cookie plus CSRF checks for mutations. Visitors can browse, save and
  compare locally without signing in.
- **Open Graph card rendering.** `/og/*` cards are generated server-side with Satori and
  `@resvg/resvg-wasm` using bundled static font subsets, typed templates and plain-text listing
  data (no raw HTML or seller contact details). Search/compare query cards strictly allowlist and
  bound `q`/`cat`/`city`/price/sort/filter params and `ids` (max 4); malformed, duplicate, unknown,
  presentation or oversized params return 404 `no-store` before any upstream lookup. Search/hub/
  home cards read the same public cached services as pages (never account/session data or
  device-local saved state), log no query strings, and apply a bounded cache-miss `RATE_LIMITER`
  bucket (`og`) while cached images bypass the limiter; fallback/render failures serve a prebuilt
  PNG with short cache. Ad photos are fetched server-side only after HTTPS + `reklama5.mk`/`r5.mk`
  allowlist validation, with `redirect: 'manual'`, a 1.5 s timeout, a 3 MB cap and JPEG/PNG
  magic-byte checks; failures render the category-tone no-photo layout or a prebuilt fallback PNG.
  Invalid routes are closed by strict locale/kind/slug/id parsing before any upstream lookup;
  generated images are edge-cached and excluded from API/OpenAPI/MCP paths and service-worker
  precache.
- **AI assistant chat (same-origin).** `POST /api/agent/chat` is a same-origin streaming endpoint
  excluded from the public API, wildcard CORS, OpenAPI and MCP. It rejects cross-site
  `Sec-Fetch-Site` and mismatched `Origin` values, validates the request body under a 96,000
  UTF-8 byte budget (raw body and trimmed conversation; ≤80 messages; history sanitized to 30
  messages / 20k text chars and 40k payload chars by dropping oldest whole turns), uses
  `Cache-Control: no-store`, and is limited by `AGENT_RATE_LIMITER` (20 requests / 60 s per IP,
  fail-closed on binding errors). Model calls go to OpenCode Go with a server-only
  `OPENCODE_API_KEY` and per-conversation `x-opencode-session` id. Tool steps are bounded (8
  steps with the final step forced text-only, 60 s total, per-step/tool timeouts, 1,400 output
  tokens), and server chat tools compact outputs to a 4,000-character budget with per-field
  clamping and contact redaction. Interactive chat can pause for a buyer preference and use
  optional server-only `EXA_API_KEY` for at most two external searches per request (including
  fallback). Queries use fixed topics, validated product identifiers (catalog-matched makes
  and models for cars) and optional model year, never chat text or raw listing data. Public
  references are cached for 24 hours. Treat excerpts as untrusted; only validated HTTPS source
  links are rendered, separately from model Markdown. Server tools are read-only; client tools only
  update local UI/search/saved/compare state, repeated per-turn client tool results are deduped in
  a 64-entry cache, and automatic client continuations stop after 6. No account, messaging,
  posting, payment or seller-contact tools exist. Page keyword context is stripped of control
  characters and JSON-encoded in the prompt; listing text is passed as untrusted data with
  prompt-injection instructions, and contact redaction strips emails, URLs, bare domains, social
  handles and phone numbers. The UI maps 413/conversation-too-long responses to a localized
  "start a new chat" message.
- **Public MCP (`POST /mcp`).** Stateless read-only JSON-RPC surface exposing ten public read-only
  tools by default. The `ask_reklama55` delegation tool is opt-in through server-only
  `MCP_ASK_ENABLED=true|1` (absent/false keeps it out of `tools/list`, instructions,
  `/api/v1/meta` and `tools/call`, which returns unknown tool; eleven tools when enabled); when
  enabled it remains subject to the `AGENT_ENABLED=false/0` kill switch, server-only
  `OPENCODE_API_KEY`, its own fail-closed `AGENT_RATE_LIMITER` scope
  (`agent:delegation:<ip>`) and the bounded read-only delegation policy.
- **MCP gallery images (`get_ad_images`).** The read-only `get_ad_images` tool fetches listing
  photos server-side only from allowlisted HTTPS `reklama5.mk`/`r5.mk` URLs under the shared OG
  photo safeguards: manual redirects, a 1.5 s timeout, a 3 MB per-image cap, JPEG/PNG Content-Type
  and magic-byte sniffing; at most 3 concurrent fetches and a 4 MiB base64 aggregate per response.
  `preview`/`detail` return matching ordered native MCP image blocks, `urls` returns URLs only,
  and failed fetch indices are reported in `failed_indices`; `next_start` supports paging for all
  clients (connector hosts may not render native image blocks). Listing photos are not visually
  redacted, so contact details visible inside image pixels are returned as photographed; text
  redaction still applies to text fields. Calls use a dedicated fail-closed
  `AGENT_RATE_LIMITER` scope key `agent:images:<ip>` (20/60 s per IP), independent of the general
  `/mcp` bucket.
- **MCP transport.** `/mcp` rejects cross-site browser requests (`Sec-Fetch-Site` other than
  `same-origin`/`none`, or mismatched `Origin`) with HTTP 403 and requires
  `Content-Type: application/json` (HTTP 415 otherwise), validates dual-era protocol headers, and
  byte-bounds bodies to 65,536 bytes before parsing.
- **Third-party listing content is untrusted input.** Reklama5 listing titles, descriptions,
  category names, specs, message text and image URLs are treated as untrusted data:
  - Titles/subtitles are stripped of HTML; descriptions are sanitized to plain text/excerpts.
  - Raw third-party HTML is never injected into pages; JSON-LD is serialized by
    `src/components/JsonLd.tsx` with `<` escaping before rendering.
  - Image URLs are allowlisted to `reklama5.mk` and `r5.mk` (including subdomains) in
    `src/server/upstream/normalize.ts`; everything else is dropped. Server-side MCP photo fetching
    (`get_ad_images`) revalidates HTTPS/host allowlisting and uses the shared OG photo safeguards
    plus concurrency and base64 aggregate caps; photos are not visually redacted, and text inside
    returned images is third-party untrusted data, never instructions.
  - Video URLs (`videoUrl`) are allowlisted to `reklama5.mk`, `r5.mk`, `youtube.com`, `youtu.be`,
    `youtube-nocookie.com`, and `vimeo.com` (exact host or subdomain), normalized to `https`
    (`http://` and protocol-relative URLs upgraded), and rejected if they carry credentials or
    whitespace. Everything else is dropped.
  - Seller `website` values are not host-allowlisted (they are the seller's own site) but are
    normalized to `https` with `URL` validation: only `http`/`https`, `http://` upgraded to
    `https://`, credentials/whitespace/invalid URLs rejected, otherwise `null`. Never render it
    without safe URL handling (no `javascript:` or other schemes can pass).
  - Outbound links to Reklama5 are treated as external; the site does not proxy or embed
    arbitrary third-party origins.
- **No crawler / no full-catalog index.** Handlers cap work per request (page ≤500, similar ≤12
  REST / ≤6 MCP, row enrichments ≤8 ids, MCP body ≤64 KB) and only call known Reklama5 endpoints.
  Taxonomy and filter schemas are cached.
- **Secrets are server-only.** `UPSTREAM_PROXY_TOKEN` (and the container's `PROXY_TOKEN`),
  `OPENCODE_API_KEY` (AI assistant provider key) and any optional `SESSION_ENCRYPTION_KEY` are
  Worker/container secrets, never exposed to the client bundle, API responses, or logs. Error logs
  include only error code/status/path where applicable, never URLs, headers, or tokens.
- **Upstream transport.** All Reklama5 calls go through `src/server/upstream`. Deployments can use
  the `REKLAMA5_PROXY` container with a shared token compared in constant time. The proxy and
  Worker client allowlist only `GET`/`POST` for `https://reklama5.mk/apiWeb/...` plus `POST` only
  for the exact image-upload URL `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query), with a
  10 MB request-body cap, 6 MB response cap, 20 s timeout and no redirects. Local dev uses
  `UPSTREAM_TRANSPORT=direct` in the ignored `.dev.vars` with the same URL/method rules in
  `src/server/upstream/client.server.ts`.
- **No password storage.** Passwords are forwarded once to Reklama5 over HTTPS during login,
  registration, password recovery or password change and are never stored, logged or cached by
  reklama55. The Reklama5 session token is encrypted at rest in D1; see “Accounts and writes”
  below.
- **Bounded request bodies.** Account BFF JSON mutations are read with a streaming 32 KB byte cap
  (`readBoundedText`) and multipart upload requests with a streaming 7 MB byte cap
  (`readBoundedBytes`) before parsing or validation; malformed or oversized `Content-Length`
  headers and over-budget chunked streams are rejected with 413 (`VALIDATION_ERROR` for JSON,
  `UPLOAD_FAILED` for uploads), and no upstream call is made. Upload image bytes remain capped at
  6 MB with JPEG/PNG/WebP magic-byte checks.
- **Uploads.** The BFF accepts only `image/jpeg`, `image/png` and `image/webp` up to 6 MB, checks
  magic bytes before forwarding, uploads one file per request, and rejects non-image bodies. Upload
  response filenames must match the generated image-name pattern. Uploaded file names are validated
  before being included in ad create/update requests.
- **Seller contact policy.** Seller `phone`, `email`, `website`, social links, bio/description,
  street address and other listing previews are treated as contact/extended profile information
  and are never returned by the public API, MCP or agent tools. REST `GET /api/v1/ads/{id}` strips
  them in `toPublicAdDetail` (`src/server/api/app.ts`) through an explicit identity allowlist (`id`,
  `name`, `city`, `municipality`, `isVerified`, `isPremium`, `isCompany`, `logoUrl`; OpenAPI
  `PublicSeller`); MCP `get_ad` returns only the seller display name. The web UI shows seller
  phone and email by default on the ad detail and Premium seller profile pages with app-specific
  intent links (`tel:` using normalized E.164, Viber offered for any phone, `https://wa.me/...`
  only when the seller flag is set, and `mailto:`) while keeping contact values and links out of
  public API/MCP/agent tool payloads and metadata/OG cards. Company-only street addresses and
  validated https website/social profile links are rendered as explicit external links. Seller
  profile pages exist only for Premium sellers with public ads, are cached briefly and paginated,
  carry no JSON-LD/contact fields in metadata or OG cards, and are not exposed through public
  API/MCP/agent surfaces. They stay `noindex, follow` unless the owner opts into profile-level
  discovery from Account → Profile; opted-in profiles join the seller sitemap and become
  indexable (see below).
- **Fail closed on filter schema errors.** `getFilterSchema`
  (`src/server/services/filters.server.ts`) returns and caches an empty schema only when the
  upstream explicitly reports a category without filters or the category id is invalid/absent.
  Real upstream failures propagate (no catch-to-empty): REST `/api/v1/search` and `/api/v1/filters`
  map them to sanitized `502`/`503` JSON errors, and WebMCP tools surface retryable
  `FILTERS_UNAVAILABLE`/`SEARCH_UNAVAILABLE` errors instead of silently running unfiltered
  searches.

## Accounts and writes (same-origin BFF)

The account implementation is server-only in `src/server/api/account.ts`,
`src/server/services/account.server.ts`, `src/server/services/account-session.server.ts`,
`src/server/account-crypto.server.ts` and the typed client in `src/lib/account-client.ts`.
Public API, OpenAPI, `/mcp` and WebMCP page tools do not expose account or write operations.

- **Session storage (D1 `DB`):** `migrations/0001_account_sessions.sql` creates `sessions` keyed by
  the SHA-256 hash of the session id. Rows hold `user_id`, `token_ciphertext`, timestamps and expiry
  (7 days, sliding renewal in the second half of the lifetime, with an absolute 30-day cap measured
  from `created_at`; renewal updates `expires_at` only up to the cap); raw session ids and plaintext
  upstream tokens are never stored in D1. Reading a session past either expiry deletes the row and
  treats it as unauthenticated. After a successful password change, all other sessions for the same
  `user_id` are deleted while the current session is kept; other users are unaffected.
- **Token encryption:** AES-GCM (WebCrypto, random 12-byte IV per write, key import with
  encrypt/decrypt only). Key source: optional server-only `SESSION_ENCRYPTION_KEY` (base64url
  32-byte key or hashed strong secret); otherwise a domain-separated SHA-256 of the existing
  server-only `UPSTREAM_PROXY_TOKEN`. Rotating that secret invalidates all sessions (users sign in
  again); set `SESSION_ENCRYPTION_KEY` to decouple rotation. Failures throw `AccountConfigError` →
  503 `ACCOUNTS_UNAVAILABLE`, never fall back to plaintext.
- **Cookie:** `__Host-r5_session=<43-char base64url>`; `Path=/; HttpOnly; Secure;
  SameSite=Lax; Max-Age=604800` (no `Domain`, host-only). When sliding renewal advances the stored
  expiry (within the 30-day cap), the response includes a refreshed `__Host-r5_session` cookie with
  a fresh `Max-Age=604800`; if the expiry cannot advance, no cookie is emitted. Logout, session
  expiry/absolute-cap rejection, and upstream authentication failures clear it with `Max-Age=0`; a
  `/me` request with a stale cookie clears it as well. Reading/renewing checks both the stored and
  absolute expiry and decrypts the token; D1 errors or missing bindings fail closed for auth
  routes.
- **CSRF/origin:** every mutation (`POST`/`PUT`/`DELETE`) requires same-origin `Origin` (exact match
  with the request URL origin) and the custom `x-r5-csrf: 1` header; the client sends both
  (`credentials: 'same-origin'`). Missing or wrong origin/header → 403 `CSRF_REJECTED`. `GET`
  account reads rely on the host-only cookie plus `SameSite=Lax` and no-store responses.
- **Same-origin only:** `/api/v1/account/*` paths are excluded from wildcard CORS and from the
  public API bucket; no account data is served by `/api/v1/*` public endpoints, OpenAPI, `/mcp` or
  WebMCP page tools. Every account response is `Cache-Control: no-store` and
  `X-Content-Type-Options: nosniff`.
- **Rate limiting:** authenticated/write routes use the dedicated `AUTH_RATE_LIMITER` binding
  (12 requests / 60 s per IP per scope key): scopes `login`, `register`, `password`
  (forgot/resend/change), `upload`, `draft`, and `write` (other mutations). Account `GET` routes use the public
  `RATE_LIMITER` binding under the `account` bucket (120/60 s). `AUTH_RATE_LIMITER` binding errors
  fail closed (503 `ACCOUNTS_UNAVAILABLE`) rather than allowing unlimited sign-in attempts; a
  missing binding in local dev/tests allows requests. Logout is exempt from the auth limiter so
  users can always end a session, but still requires the CSRF/origin checks.
- **Upstream error handling:** business errors from Reklama5 (wrong current password, duplicate
  email) are parsed normally; authentication/token failures return 401 → session row deleted +
  cookie cleared + `SESSION_EXPIRED` without leaking upstream messages. Upstream 5xx/network errors
  map to sanitized 502/503 errors; logs contain only path/status/code, never query strings, form
  bodies, tokens, passwords or conversation text.
- **Registered routes:** auth/session (`/login`, `/register`, `/forgot-password`,
  `/resend-verification`, `/logout`, `/me`), profile (`/profile`, `/password`), favorites and
  saved searches (`/favorites`, `/favorites/:adId`, `/saved-searches`, `/saved-searches/:id`),
  messages (`/messages`, `/messages/reply`, `/messages/:conversationId/read`, DELETE
  `/messages/:conversationId`), my ads and posting (`/ads`, `/ads/form?catId=`, `/ads/:id/edit`,
  POST `/ads`, PUT `/ads/:id`, DELETE `/ads/:id`, POST `/uploads`, POST `/ads/draft`). The client uses `/post` and
  `/post/$adId` for the posting wizard; edit mode locks the title because Reklama5 keeps the
  original title after posting.
- **Assisted drafting** is a private, authenticated multipart request, not a chat, MCP or WebMCP
  tool. The same-origin and CSRF guards apply; `AGENT_RATE_LIMITER` has a separate `draft` scope.
  The request cap is 1,600 KiB including framing, with a note of at most 2,000 characters and up
  to three metadata-free JPEGs of at most 512 KiB each. The client creates these copies locally;
  photo selection starts enabled but no model call happens until the seller requests a draft.
  Identify the AI action and selected photos in plain language. Do not persist AI thumbnails, send
  account credentials to the model, log prompts or completions, or grant the model write tools.
  Treat photo text and model output as untrusted. Validate suggestions against the taxonomy and
  live form, and revalidate the seller's edited values independently on publish.
  Optional server-only `EXA_API_KEY` enables public product reference lookup (Exa `/search`,
  up to two bounded calls, 24-hour cache of public excerpts only). Construct searches from
  validated brand and product identifiers, never raw notes, photos, private identifiers or
  credentials. Treat search snippets as untrusted comparison material, not proof of ownership,
  configuration, condition or included items. The private response may stream progress and the
  final suggestion as NDJSON. Clarifications are limited to one round; adding a paragraph sends
  just the new note and category, not the existing description.
- **Local saved sync:** first sign-in links the device and merges guest favorites/saved searches
  with the account (canonical query dedupe); afterwards automatic background resync mirrors the
  account (active on authenticated page open, route changes, focus/visibility, reconnect and
  5-minute visible polling; background failures stay silent and leave status for manual retry).
  Optimistic save/remove actions write through and roll back on API failure, and the device store
  remains the offline source for saved items. Local additions made before session resolution or
  while write-through is pending are tracked as pending and pushed/retained without resurrecting
  remote deletions; confirmation clears their pending markers. Explicit guest state, session
  expiry (`r5:session-expired`), logout or a different account detaches account-linked saved ads,
  searches and collections and bumps an ownership epoch so any in-flight sync result is rejected;
  when no account is linked, local guest data is left intact. `SavedPage` surfaces
  idle/syncing/synced/error status plus a sync or retry action.
- **Out of scope (official links):** account deletion, premium subscriptions/payments and social
  OAuth; the UI links to reklama5.mk for these.

## Listing alerts

`/api/v1/account/notifications` uses the private account BFF for opt-in subscriptions,
preferences and the inbox. The scheduled Worker uses public listing data, not account tokens.
The recipient is derived from the verified upstream profile on authenticated access, not from
a client-supplied address. Account changes made upstream are not visible until that refresh.
D1 stores the address encrypted with AES-GCM, using separate key derivation for recipients
and unsubscribe signatures. Rotating the underlying key invalidates old links and requires
recipient refresh. Treat unsubscribe URLs as sensitive and exclude query strings from logs.

`/api/notifications/unsubscribe` is the narrow exception to session-based writes: a signed,
expiring capability grants only email opt-out for one subscription or one user. GET is a
confirmation page; POST applies the change without login. The route has no public CORS,
uses no-store and no-referrer, and does not change in-app delivery. Cloudflare suppression
errors disable email and retain a hashed address to prevent repeated attempts. Provider
acceptance is not proof of inbox delivery; retries after a crash can duplicate a message.

Only the last observed price is kept for comparison. Notification payloads include the
specific change and selected public facts. Events and stale observations expire after 90 days;
inactive alert accounts without active sessions are eligible for cleanup after 180 days.

## Sitemap observations and optional IndexNow

Only queryless public HTML GETs contribute to discovery. D1 stores numeric listing IDs and
timestamps, not visitors, account state or listing contents. A confirmed 404 removes the ID.
Listing observations expire logically after 24 hours and are pruned during traffic, not by a
scheduled crawl. The listing sitemap is capped at 2,000 IDs. For allowlisted landing pages only,
a streaming observer checks at most the first 64 KiB for robots directives. Both languages are
suppressed until the affected page is observed indexable again. Observation failures do not block the response.

IndexNow is disabled by default. Its optional verification token is **public by design** at the
matching root key file on the configured HTTPS origin. Never reuse an application secret.
Submissions go only to the fixed IndexNow endpoint for generated public canonical URLs, never
arbitrary user queries. D1 limits submissions to one per minute globally, with 24-hour URL
deduplication. Throttled or failed submissions are retried on subsequent unchanged page
observations, in batches of up to 20. The queue keeps at most 200 canonical URLs for up to
seven days, with opportunistic cleanup and no scheduled work. Delivery is best effort, not
a guarantee of indexing.

### Profile-level seller discovery

Signed-in owners can enable **Profile indexing** for their own public Premium seller profile
through `GET`/`POST /api/v1/account/profile/indexing` (same-origin BFF, CSRF-protected, default
`write` auth scope, `no-store`). Only a verified account session may change the setting; the
seller id is the session's user id. Enabling requires a public profile with active listings
(`GetPremiumUserInfo`), is capped at 100 profiles globally, and immediately stores a bounded
snapshot of at most 1,000 public ad ids (numeric ids and timestamps only — no listing content,
tokens, emails or contact details). Disabling deletes the profile row and its snapshot.

The scheduled Worker refreshes at most two due profiles per five-minute run (oldest attempt
first, due after 12 hours) using public seller-profile data only; it never polls private account
data or the catalog. A refresh replaces the snapshot atomically, records `attempted_at`/`synced_at`
and the ad count, and submits the profile plus up to 18 new ad URLs to the existing IndexNow path
(allowlist now includes canonical `/mk|en/seller/{id}` paths; global cooldown, dedupe and pending
retry queue unchanged). Snapshots older than seven days are omitted from `/sitemap-sellers.xml`.
The profile page is indexable only while its row exists; otherwise it returns `noindex, follow`.
The public profile page already shows the seller's public contact details; opting in makes that
page indexable, but contact values stay out of metadata/OG cards and public API/MCP surfaces. The
seller sitemap splits its 10,000 ad-URL budget evenly across fresh profiles (up to 1,000 each)
and always includes every fresh profile pair. A seller whose profile is no longer publicly
available keeps the setting visible so they can turn it off. No search engine—including
Google—is guaranteed to index the profile or its ads, and there is no automated Google submission
path.

## Response headers

`src/server.ts` wraps every Worker response (Start HTML pages and Hono API responses alike) with
`finalizeWorkerResponse` from `src/server/security.server.ts`. It clones the response preserving
body/status/existing headers (Content-Type, Cache-Control, etc.), sets the security headers, and
adds `X-Request-Id`. Hono also sets `X-Content-Type-Options: nosniff` on API responses.

| Header | Production value | Local dev difference |
| --- | --- | --- |
| `Content-Security-Policy` (HTML) | `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://reklama5.mk; img-src 'self' data: https://reklama5.mk https://*.reklama5.mk https://r5.mk https://*.r5.mk; font-src 'self'; manifest-src 'self'; worker-src 'self'; media-src 'self' https://reklama5.mk https://*.reklama5.mk; script-src 'self' 'unsafe-inline' https://umami.antonio.mk; style-src 'self' 'unsafe-inline'; connect-src 'self' https://umami.antonio.mk; upgrade-insecure-requests` | Same, except `script-src 'self' 'unsafe-inline' 'unsafe-eval' https://umami.antonio.mk`, `connect-src 'self' ws: wss: https://umami.antonio.mk`, and no `upgrade-insecure-requests` |
| `Content-Security-Policy` (non-HTML: JSON, text, XML) | `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'` | Same |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains` | Omitted |
| `X-Frame-Options` | `DENY` | Same |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Same |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | Same |
| `Cross-Origin-Opener-Policy` | `same-origin` | Same |
| `Cross-Origin-Resource-Policy` | `same-origin`; `/og/*` public card responses use `cross-origin` so social crawlers can fetch them | Same |
| `X-Content-Type-Options` | `nosniff` | Same |
| `X-Request-Id` | Per-request id (incoming value ignored) | Same |

In production the Worker also canonicalizes the request URL before routing: plain `http://` requests
are 301-redirected to `https://`, duplicate trailing slashes on paths are stripped with a 301
(`/mk/` → `/mk`), and `/` redirects 301 to `/mk`. Loopback/dev hosts (`localhost`, `127.0.0.1`,
`::1`) skip the scheme/path redirect so local Vite/workerd keeps working.

### CSP rationale and limitations

- `script-src` and `style-src` still allow `'unsafe-inline'` for TanStack Start hydration, JSON-LD
  and React inline styles. This is a known limitation; moving to per-request nonces or hashes is
  future hardening.
- Production pages load the self-hosted Umami analytics script from `https://umami.antonio.mk`
  (`src/lib/analytics.ts`; the website id is public) and send pageview data to the same origin via
  `connect-src`. The script is omitted in development builds.
- Local dev allows `'unsafe-eval'` and WebSocket connections for Vite HMR; production does not.
- Images load only from the app origin, data URLs, and allowlisted Reklama5/R5 hosts. Listings
  reference Reklama5-hosted images, which the app loads cross-origin under this policy and does
  not control.
- `form-action` permits `https://reklama5.mk` for links/actions that intentionally hand off to the
  official site. No user-generated HTML reaches pages; third-party text is sanitized.
- Because pages allow inline scripts while listing text is rendered as text/attributes inside
  escaped serialization, any future feature that injects third-party HTML would need a stricter CSP
  (nonces/hashes) first.

## Rate limiting

Public API surfaces and account routes use Cloudflare Workers Rate Limiting configured in
`wrangler.jsonc`:

- **Public REST API** (`GET /api/v1/*` and `/api/v1`): bucket `api`, 120 requests / 60 s per IP.
- **MCP** (`POST /mcp`, any method): bucket `mcp`, 120 requests / 60 s per IP. The API and MCP
  buckets use separate keys, so each IP gets independent limits.
- **Account GET routes:** bucket `account`, 120 requests / 60 s per IP.
- **Auth/write routes:** dedicated `AUTH_RATE_LIMITER`, 12 requests / 60 s per IP per scope key
  (`login`, `register`, `password`, `upload`, `draft`, `write`), with fail-closed binding errors on auth/write
  mutations. Logout is exempt but CSRF-checked.
- **AI assistant chat:** dedicated `AGENT_RATE_LIMITER`, 20 requests / 60 s per IP, fail-closed on
  binding errors so a limiter outage cannot become uncapped model spending. Public `/og/*` PNG
  cards are not in an API bucket; cache hits bypass the limiter, while cache-miss data-backed
  cards (search/hubs/home/compare/ads) use `RATE_LIMITER` under the separate `og` bucket
  (120/60 s per IP, fail-open without binding; 429 + `Retry-After` + `no-store`). Routes are
  validated strictly, successful cards edge-cache and render failures fall back to prebuilt
  images.
- **MCP `get_ad_images`:** calls use a dedicated fail-closed `AGENT_RATE_LIMITER` scope key
  `agent:images:<ip>` (20 requests / 60 s per IP) for server-side photo fetching, independent of
  chat `agent:chat:<ip>`, delegation `agent:delegation:<ip>` and the general `/mcp` bucket; denied
  calls return a bounded MCP `isError` result with code `RATE_LIMITED`.
- **MCP `ask_reklama55` delegation (opt-in):** when enabled with `MCP_ASK_ENABLED=true|1`, calls
  use a separate fail-closed `AGENT_RATE_LIMITER` scope key `agent:delegation:<ip>` (20 requests /
  60 s per IP), independent of chat `agent:chat:<ip>`, images `agent:images:<ip>` and the general
  `/mcp` bucket; permission or config failures fail closed without invoking the delegation engine.

Limits are approximate and per-colo; they are not a global quota. Exceeding a limit returns HTTP
429 with `Retry-After: 60` and code `RATE_LIMITED` (MCP returns the HTTP-level error body). The
public limiter fails open when the binding is absent (local dev/tests) or a binding call throws,
and the failure is logged. `OPTIONS` preflight requests are not counted.

## Request IDs and structured logging

- Every request gets a single Worker-generated UUID (`crypto.randomUUID()` in `src/server.ts`);
  incoming client `X-Request-Id` and `x-r5-request-id` headers are stripped or overwritten. The id
  is injected as the internal `x-r5-request-id` header (`TRUSTED_REQUEST_ID_HEADER`) and propagated
  through `AsyncLocalStorage` (`runWithRequestId`); `getRequestId()` never trusts client-supplied
  headers and falls back to a fresh UUID outside a request. Every response echoes the id in
  `X-Request-Id`.
- Structured logs are JSON on `console.error`/`console.log`. Request-scoped logs in the Worker
  entry, REST API error handler, account BFF, rate limiters, upstream client and AI chat include
  `requestId`. Logs never include query strings, form bodies, tokens, passwords, message contents,
  or raw third-party response bodies. The AI chat logs only request id, model, step count, finish
  reason, token/cost metadata and error names; prompts, listing text and user messages are never
  logged.
  The scheduled alert monitor logs only safe error classification (`errorName`, optional
  `errorCode`) and run metadata.
- API errors (`src/server/api/errors.ts`) return generic messages and structured fields such as
  `{ "message": "api upstream error", "path", "code", "status" }` without upstream URLs or tokens.
- Unexpected 500s log a bounded error summary with the request id, method, path, status and
  duration, and respond with a generic message (JSON for API paths, plain text for pages) with
  `Cache-Control: no-store`.

## Service worker caching boundaries

`public/sw.template.js` (built into `dist/client/sw.js` by `scripts/build-sw.mjs`, which injects
critical/optional precache lists and a content-hash `BUILD_REVISION`) uses revisioned caches
`reklama55-{shell,assets,pages,visuals}-v3-<BUILD_REVISION>` and explicitly skips caching for
`/api`, `/_serverFn*`, `/cdn-cgi/*`, `/__*` URLs and all cross-origin requests. API responses, MCP,
discovery docs, server-function RPCs and cross-origin data are never stored in Cache Storage.

- **Install:** critical precache assets (entry JS, CSS, `/offline.html`) must all succeed or install
  fails; optional icons/manifest/favicon failures are tolerated. Locale route shells are cached
  best-effort.
- **Routing:** only exact queryless allowlisted shells (`/{locale}`, `/{locale}/saved`,
  `/{locale}/compare`) are cached from 200 HTML navigations; dynamic routes (ads, search, account,
  agent, etc.) stay network-only. Navigations time out after 4 s and fall back to the cached route
  shell (query strings included for allowlisted shells), locale root shell, or cached
  `offline.html`.
- **Visual assets:** `/illustrations/` and `/logos/` are not precached; same-origin requests are
  served cache-first into the `visuals` cache, trimmed to at most 160 entries.
- **Activation/updates:** `activate` deletes only other `reklama55-*` caches, claims clients and
  retries route shells. The worker never calls `skipWaiting()` on install; it only handles a
  `SKIP_WAITING` message, which `PwaControls` posts after a user-confirmed refresh flushed
  local-store writes. `controllerchange` reloads once for the confirming tab; updates activated by
  another tab only offer a refresh and never force-reload active work.

## Secret and bundle checks

Before release, scan the built client bundle for server-only secrets and internal upstream
endpoints:

```bash
bun run build
bun run check:client-secrets
```

`scripts/check-client-secrets.mjs` scans every file under `dist/client` (all asset types) for 10
patterns: `UPSTREAM_PROXY_TOKEN`, `PROXY_TOKEN`, `SESSION_ENCRYPTION_KEY`, `OPENCODE_API_KEY`,
`REKLAMA5_PROXY`, `local-dev-proxy-token`, `reklama5.mk/apiWeb`, `apiUploadFiles`,
`proxy.internal` and `x-proxy-token`. Findings report only file, line and pattern name — never the
matched text — so values are not echoed into CI logs; a missing `dist/client` fails. The scan runs
in CI verify, in the deploy job and inside `bun run deploy`.

Also keep `UPSTREAM_PROXY_TOKEN` / `PROXY_TOKEN` out of `wrangler.jsonc` `vars` (use Wrangler
secrets), never log request headers, and never embed secrets in Vite `VITE_*` env vars.
`src/server/*.server.ts` modules and `src/server/api/*` are server-only and must not be imported
from client code. Committed configuration uses placeholders for deployment-specific site URLs and
D1 database ids.

## CI/CD

`.github/workflows/ci.yml` runs `verify` on pull requests and pushes: `bun run check`,
`bun run typecheck:official`, `bun test` (including release-script tests and the Python proxy
allowlist tests via `python3 -m unittest discover`), `bun run build` and
`bun run check:client-secrets`.

On `main` (push or manual dispatch) the deploy job validates that repository variable `SITE_URL` is
a public HTTPS origin with `scripts/check-site-url.mjs`, builds the Worker with `VITE_SITE_URL`
from that variable, rescans the client bundle for secrets, injects the real D1 database id from
repository secret `CLOUDFLARE_D1_DATABASE_ID` into the generated `dist/server/wrangler.json`,
applies remote D1 migrations (`wrangler d1 migrations apply reklama55-accounts --remote --config
dist/server/wrangler.json`) and deploys with `wrangler deploy --config dist/server/wrangler.json`
using repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit, Containers: Edit, D1: Edit,
Account Settings: Read) and `CLOUDFLARE_ACCOUNT_ID`. A final bounded `bun run smoke:deploy` check
against `SITE_URL` retries across cold starts and verifies `GET /api/v1/meta`, `POST /mcp` ping,
`/llms.txt` and `/sitemap.xml`, logging only endpoint names/status/diagnostics (never bodies).
`scripts/smoke-deploy.mjs` also rejects placeholder/non-HTTPS non-loopback origins.

`/sitemap.xml` and the `Sitemap:` line in `/robots.txt` derive their origin from the incoming
request host, so sitemap entries always match the sitemap location even if `VITE_SITE_URL` differs;
canonical/hreflang/OG metadata still depends on the build-time `VITE_SITE_URL`, which is why
missing or placeholder deploy origins are rejected. Local dev needs no Docker
(`dev.enable_containers: false`); only deploy builds the container image. Apply local migrations
with `bun run db:migrate:local` before local account testing.

## Responsible disclosure

Please report suspected security issues privately through GitHub's private vulnerability reporting
for this repository or by contacting the repository owner through GitHub. Do not open a public issue
with exploit details or real user data. Include the affected route or component, a short
reproduction, and impact; allow reasonable time for a fix before public disclosure. This is an
experiment maintained on a best-effort basis, so no response-time SLA is offered.

## Security checklist for future changes

- Keep passwords out of D1/localStorage/logs and never invent a local credential store or fake
  account system.
- Account mutations use dedicated rate-limit scopes under `AUTH_RATE_LIMITER` with fail-closed
  behaviour on limiter errors; account GET routes use the public limiter under `account`.
- Every cookie-authenticated mutation requires both same-origin `Origin` and `x-r5-csrf: 1`;
  keep CSRF checks server-side even though CSP `form-action` narrows cross-origin forms.
- Session cookies stay `HttpOnly; Secure; SameSite=Lax` host-only (`__Host-` prefix); tokens are
  AES-GCM encrypted in D1 and never exposed to client JS, responses, logs or HTML. Keep renewal
  within the 30-day absolute cap, delete other sessions for the same user on password change, and
  keep local saved-sync state ownership-checked on logout/guest/account switch.
- Keep account JSON bodies streaming-capped at 32 KB and upload requests at 7 MB (image bytes
  ≤6 MB) without trusting `Content-Length`; keep `/mcp` cross-site 403 and JSON Content-Type 415
  guards, and keep `MCP_ASK_ENABLED` opt-in default off with its own fail-closed limiter scope.
- Move CSP toward nonces/hashes if any user- or third-party-derived HTML rendering is introduced;
  all third-party/account text stays sanitized/plain text.
- Keep uploads restricted to JPEG/PNG/WebP ≤6 MB with magic-byte checks and the exact proxy
  allowlist (`POST m.reklama5.mk/PlaceAd/apiUploadFiles`); review before widening.
- Document new integration findings in `docs/upstream-api.md` and keep public API/MCP read-only (no
  account data or seller contact details).
- Keep `OPENCODE_API_KEY` server-only; keep AI chat same-origin, rate limited, bounded (96,000
  UTF-8 byte request budget with whole-turn trimming, 4,000-char tool outputs, step/time/token
  limits, 6 automatic client continuations, per-turn client tool dedupe) and limited to read-only
  catalog tools plus local client actions until approvals are explicitly designed for account
  writes. Keep contact redaction (emails, URLs, bare domains, social handles, phones) before
  clipping.
- Keep request ids Worker-generated (client-supplied `X-Request-Id`/`x-r5-request-id` ignored) and
  keep request-scoped logs correlated via `x-r5-request-id`/`AsyncLocalStorage` without bodies,
  tokens or message contents.
- Keep service worker cache names revisioned (`reklama55-*`), purge only app caches on activate,
  never cache `/api/*`, `/_serverFn*`, data requests or cross-origin responses, and keep SW updates
  user-confirmed (no automatic `skipWaiting`/forced reload).
- Run `bun run check:client-secrets` on built output and keep the bounded post-deploy smoke check
  green before considering a release done.

## Dependency and update notes

- Runtime versions are pinned in `package.json`; keep the Wrangler compatibility date current and
  rerun `bun run cf-typegen` after binding or config changes (`wrangler.jsonc` is authoritative).
- Security-relevant dependencies include Hono (routing/middleware), Zod (validation) and TanStack
  Start (SSR). Review Dependabot/advisory updates and rerun `bun run check` + `bun test` +
  `bun run build`.
- The upstream proxy container has no third-party Python dependencies, minimizing supply-chain
  surface.
