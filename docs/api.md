# Public read-only agent API (Milestone C4a)

The Worker exposes a public, read-only surface for agents and developers alongside the TanStack
Start site. All data is normalized from the Reklama5 public mobile API. There are no accounts,
writes, or crawling endpoints. `/api/v1/*` and `/mcp` are rate limited per client IP (see
[Rate limiting](#rate-limiting)); handlers also bound work with page/id/limit caps and compact
outputs.

Production base URL: `https://reklama55.antonioivanovski.workers.dev`

Entry points:

| Path | Purpose |
| --- | --- |
| `GET /api/v1/*` | Read-only REST API (JSON) |
| `GET /api/openapi.json`, `GET /openapi.json` | OpenAPI 3.1 document |
| `GET /llms.txt` | Agent-oriented plain-text guide |
| `GET /robots.txt` | Allows all paths, points to the sitemap |
| `GET /sitemap.xml` | Bounded XML sitemap with `mk`/`en` hreflang alternates |
| `POST /mcp` | Stateless MCP Streamable HTTP endpoint (JSON-RPC 2.0) |

## REST conventions

- Responses are JSON with `X-Content-Type-Options: nosniff`. Every Worker response (API and
  site) also carries `X-Request-Id`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`,
  `Cross-Origin-Resource-Policy`, a `Content-Security-Policy` (non-HTML API responses use
  `default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'`),
  and HSTS on HTTPS production; see `docs/security.md`. Use `X-Request-Id` when correlating with
  server logs.
- `Access-Control-Allow-Origin: *` is set on `/api/v1/*`, `/openapi.json`,
  `/api/openapi.json`, and `/llms.txt` (including `OPTIONS` preflight returning 204). `/mcp`,
  `/robots.txt`, and `/sitemap.xml` do not send CORS headers.
- `Cache-Control: public, max-age=...` is modest per endpoint (taxonomy/filters 3600s, search 60s,
  ads/enrichments 120s, meta 300s).
- Malformed query parameters are validated strictly per endpoint; search URL parsing follows the
  site parser and silently drops unknown or malformed parameters and invalid property filters.
  Use the returned `query` object as the canonical applied state.
- Errors use one shape:

```json
{ "error": { "code": "NOT_FOUND", "message": "Ad not found", "retryable": false } }
```

Error mapping:

| Status | Codes | Notes |
| --- | --- | --- |
| 400 | `INVALID_CATEGORY`, `INVALID_AD_ID`, `INVALID_LIMIT`, `INVALID_IDS`, `TOO_MANY_IDS`, `INVALID_LEVEL`, `INVALID_PARENT` | Invalid request parameters |
| 404 | `NOT_FOUND` | Missing ad or unknown route (including unknown `/api/*`) |
| 405 | — | Non-POST method on `/mcp` (`Allow: POST`) |
| 413 | JSON-RPC `-32600` | MCP request body over 64 KB |
| 429 | `RATE_LIMITED` | Per-IP rate limit exceeded; `retryable: true`, `Retry-After: 60` (applies to `/api/v1/*` and `/mcp`) |
| 500 | `INTERNAL_ERROR` | Unexpected server failure (generic message) |
| 502 | `UPSTREAM_HTTP`, `UPSTREAM_BAD_RESPONSE`, `UPSTREAM_API_ERROR` | Upstream error; `retryable` reflects the upstream error |
| 503 | `UPSTREAM_BLOCKED`, `UPSTREAM_TIMEOUT`, `UPSTREAM_NETWORK` | Upstream unavailable; `retryable: true` |

Upstream errors are logged server-side with structured fields; upstream URLs, tokens, and raw
messages are never returned to clients.

### `GET /api/v1/meta`

Returns service metadata, the endpoint directory, discovery paths, data source, and disclaimer.

```json
{
  "name": "reklama55",
  "description": "Public read-only REST API over the Reklama5 mobile API, normalized for agents and developers.",
  "version": "1.0.0",
  "siteUrl": "https://reklama55.antonioivanovski.workers.dev",
  "endpoints": [{ "method": "GET", "path": "/api/v1/meta", "description": "..." }],
  "openapi": "/api/openapi.json",
  "mcp": "/mcp",
  "llms": "/llms.txt",
  "dataSource": "Reklama5 public mobile API",
  "disclaimer": "reklama55 is an independent browser for public Reklama5 classifieds..."
}
```

### `GET /api/v1/taxonomy/categories`

Optional filters: `level` (integer 1–4) and `parentId` (positive integer). Invalid values return
400 (`INVALID_LEVEL`, `INVALID_PARENT`). Returns `{ "count": number, "categories": Category[] }`.

```bash
curl 'https://reklama55.antonioivanovski.workers.dev/api/v1/taxonomy/categories?level=1'
```

### `GET /api/v1/taxonomy/cities`

Returns `{ "count": number, "cities": City[] }`. Taxonomies are cached upstream for 24h.

### `GET /api/v1/search`

Query parameters: `q` (≤80 chars), `cat` (category id), `city` (city id), `priceFrom`, `priceTo`
(EUR), `sort` (`newest` default | `price_asc`), `page` (1–500, clamps to 500), and category
property filters `f<propertyId>`, `f<propertyId>_from`, `f<propertyId>_to`. `view` is ignored.

Flow: `q` gets deterministic MK/EN smart parsing for category/city/price hints, explicit params
win, filters are validated against the category filter schema (only when `cat` is set), then
`searchAds` runs. Results are 45 per page with promoted and organic counts separated; `items` are
full normalized `AdSummary` objects in upstream order.

```bash
curl 'https://reklama55.antonioivanovski.workers.dev/api/v1/search?q=bmw&cat=24&f31=84'
```

```json
{
  "query": { "q": "bmw", "cat": 24, "f31": "84" },
  "sort": "newest",
  "page": 1,
  "pageSize": 45,
  "total": 123,
  "totalPages": 3,
  "counts": { "promoted": 2, "organic": 43 },
  "items": [
    {
      "id": 482193,
      "title": "...",
      "price": { "kind": "fixed", "amount": 8500, "currency": "EUR", "previousAmount": null },
      "imageUrl": "https://...",
      "imageCount": 4,
      "images": [{ "small": "https://...", "big": "https://..." }],
      "cityId": 1,
      "cityName": "Скопје",
      "categoryId": 24,
      "categoryName": "Автомобили",
      "publishedAt": "2026-12-15T10:00:00Z",
      "dateLabel": "...",
      "specs": ["..."],
      "badges": {
        "promoted": false,
        "highlighted": false,
        "company": false,
        "isNew": false,
        "urgent": false
      }
    }
  ]
}
```

### `GET /api/v1/filters?catId={id}`

`catId` is required and must be a positive integer (400 `INVALID_CATEGORY` otherwise). Returns
`{ "schema": FilterSchema }` with `select`, `range`, and `unknown` controls. Schema load failures
degrade to an empty control list by the service.

### `GET /api/v1/ads/{id}`

`id` must be a positive integer (400 `INVALID_AD_ID`). Returns `{ "ad": AdDetail }` or 404
`NOT_FOUND`. Detail includes public seller fields shown on the site (including phone/email/website)
and up to 12 image URLs.

### `GET /api/v1/ads/{id}/similar?limit={n}`

`limit` is optional, integer 1–12, default 6 (400 `INVALID_LIMIT`). Returns `{ "items": AdSummary[],
"count": number }`; 404 when the source ad is missing.

### `GET /api/v1/row-enrichments?ids=1,2,3`

Comma-separated positive integer ids, deduped, 1–8 required. None/malformed → 400 `INVALID_IDS`;
more than 8 unique ids → 400 `TOO_MANY_IDS`. Returns `{ "enrichments": { "<id>": { "descriptionExcerpt": string | null, "specs": AdSpec[] } } }`.
Missing or failed ads are skipped.

## OpenAPI, llms.txt, robots.txt, sitemap.xml

- OpenAPI 3.1 (`src/server/api/openapi.ts`) documents all REST endpoints, parameters, response
  schemas (`AdSummary`, `AdDetail`, `FilterControl` union, `SearchResponse`, `ErrorResponse`, etc.)
  and is served as JSON at both `/api/openapi.json` and `/openapi.json`.
- `/llms.txt` is markdown-style plain text: key pages, REST endpoint list, machine-readable links,
  MCP tool names, data/limits notes, attribution and disclaimer. No secrets or env values.
- `/robots.txt` allows all paths and advertises the sitemap.
- `/sitemap.xml` is bounded (<100 URLs): per locale (`mk`, `en`) home, search, saved, compare,
  account, agent pages; 15 curated categories plus 8 key subcategories (`?cat=`); up to 10 root
  cities from the cached taxonomy (`?city=`). If taxonomy loading fails, the static URL set is
  still served. Every entry includes `hreflang` alternates for `mk`, `en`, and `x-default`; XML
  special characters are escaped.

## MCP endpoint (`/mcp`)

Stateless MCP Streamable HTTP over JSON-RPC 2.0. Only `POST` is supported; `GET`/other methods
return 405 `{ "error": "Use POST with JSON-RPC 2.0" }` with `Allow: POST`. No CORS headers, no
sessions, no server-side state, and no request-body logging.

Supported JSON-RPC methods:

- `initialize` → echoes the requested `protocolVersion` (default `2025-03-26`), reports
  `capabilities.tools.listChanged: false`, `serverInfo: { name: "reklama55", version: "1.0.0" }`,
  and short instructions.
- `notifications/initialized` and any notification without `id` → HTTP 202 with empty body.
- `ping` → `{}`.
- `tools/list` → the public read-only tools below.
- `tools/call` → executes a tool. Unknown tool names and structurally invalid params return
  JSON-RPC `-32602`; argument and upstream failures return a successful JSON-RPC response whose
  `result` has `isError: true` and text JSON `{ "error": ..., "code": ..., "retryable": ... }`.
- Unknown method → `-32601`; invalid request / batch arrays → `-32600` (HTTP 400); malformed JSON
  → `-32700` (HTTP 400); request body over 64 KB → `-32600` (HTTP 413).

All tools carry `annotations: { readOnlyHint: true, untrustedContentHint: true }`. Outputs are
`{ content: [{ type: "text", text: JSON.stringify(payload) }] }` bounded to roughly 1500
characters (arrays shrink if needed) and remain valid JSON. Listing/category text is untrusted
upstream content.

| Tool | Arguments | Returns (compact JSON text) |
| --- | --- | --- |
| `search_ads` | `query?`, `category?` (name/id), `city?` (name/id), `price_min?`, `price_max?`, `sort?` (`newest`\|`price_asc`), `page?` (1–500), `filters?` (object of `f*` values) | `total`, `page`, `page_size`, `total_pages`, `applied` (canonical query string), `url`, `returned`, `truncated`, up to 8 `items` (`id`, `title`, `price`, `location?`, `category?`, `url`) |
| `get_ad` | `id` (required) | `id`, `title`, `price`, `location?`, `category?`, `posted_at?`, `specs` (≤12 `{label,value}`), `description_excerpt?` (≤300 chars), `seller_name?`, `url`, `image?` (first image) |
| `get_filter_options` | `category?` (name/id) | `category` (`id`, `title`, `title_en`), `controls_total`, `controls_truncated`, controls with `kind`, `key`/`from_key`/`to_key`, `label`/`label_en`, `unit?`, `depends_on?`, `options` (capped at 40, with `options_total`/`options_truncated`) or range `presets` (≤8 with `presets_total`) |
| `list_categories` | `parent_id?`, `level?` (1–4) | defaults to top-level roots; `parent_id`, `level`, `total`, `returned`, `truncated`, items `{ id, title, title_en?, has_children }` |
| `similar_ads` | `id` (required), `limit?` (1–6, default 6) | `id`, `count`, up to 6 compact `items` |

Name resolution: numeric ids are checked against the taxonomy; names are matched via folded
title matching plus the same MK/EN smart-search aliases used by the site. Missing categories or
cities return `isError: true` with actionable guidance (`CATEGORY_NOT_FOUND`, `CITY_NOT_FOUND`).

No-PII and read-only guarantees for MCP:

- `get_ad` never returns seller `phone`, `email`, or `website` (only the public display name).
  Public REST `/api/v1/ads/{id}` matches the public site detail and does include those seller
  contact fields; do not confuse the two surfaces.
- No write, account, login, or messaging methods/tools exist; unknown methods are rejected.
- No upstream secrets, proxy tokens, or raw upstream URLs are exposed by any endpoint.

## Limits, attribution and future work

- Bounds: search page ≤500 (45 results/page); MCP search items ≤8; similar ads ≤12 REST / ≤6 MCP;
  row enrichments ≤8 unique ids; MCP body ≤64 KB; taxonomy/sitemap static lists bounded.
- No full-catalog index or crawler endpoints; taxonomy and filter schemas are cached upstream.
- Attribution: data comes from the Reklama5 public mobile API. reklama55 is an independent
  project, not affiliated with Reklama5; verify listing details with the seller.
- Handlers cap work per request; edge rate limiting is described below.

## Rate limiting

Rate limiting uses the Cloudflare Workers Rate Limiting binding configured in `wrangler.jsonc`
(`RATE_LIMITER`, simple limiter: **120 requests per 60 seconds** per key), applied in the Hono
middleware in `src/server/api/app.ts`.

| Surface | Bucket key | Effective limit |
| --- | --- | --- |
| `GET /api/v1/*` (also `/api/v1`) | `rate:api:<cf-connecting-ip>` | 120 requests / 60 s per IP |
| `POST /mcp` (any `/mcp` method) | `rate:mcp:<cf-connecting-ip>` | 120 requests / 60 s per IP |
| `/api/openapi.json`, `/openapi.json`, `/llms.txt`, `/robots.txt`, `/sitemap.xml` | not limited | — |

- The API and MCP buckets have separate keys, so each IP independently gets 120/min on REST and
  120/min on MCP (both use the same 120/60 binding policy). `OPTIONS` preflight requests are not
  counted.
- When limited, the response is HTTP **429** with `Retry-After: 60`, `Cache-Control: no-store`,
  and the standard error shape:

  ```json
  { "error": { "code": "RATE_LIMITED", "message": "Too many requests. Retry shortly.", "retryable": true } }
  ```

  CORS-enabled paths include `Access-Control-Allow-Origin: *` on the 429 so browser clients can
  read it. MCP returns this HTTP-level error body (not a JSON-RPC error envelope).
- Client identity is the `cf-connecting-ip` header set by Cloudflare; outside Cloudflare (local
  dev/tests) the key falls back to `local`. If the binding is absent (Bun tests, local dev), or
  if the binding call throws, requests are allowed (fail-open; failures are logged as
  `rate limit check failed`). Limits are per-colo and approximate.
- See `docs/security.md` for headers, logging/request IDs, and the full security posture.
