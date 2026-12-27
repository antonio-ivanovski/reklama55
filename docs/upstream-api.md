# Reklama5 API integration notes

reklama55 is an independent, non-commercial experiment that explores a modern classifieds
interface using listing data from Reklama5. Sincere thanks to the **Reklama5 team** for building
and maintaining the service and API that make this experiment possible.

reklama55 is not affiliated with, sponsored by, or endorsed by Reklama5. Listings, content, the
Reklama5 name and trademarks belong to Reklama5 and their respective owners. Use the official
[Reklama5 site](https://reklama5.mk) for authoritative listings, account management, posting,
payments and paid services.

## Raw Reklama5 API (OpenAPI 3.1)

**[Open in Swagger Editor](https://editor.swagger.io/?url=https%3A%2F%2Fraw.githubusercontent.com%2Fantonio-ivanovski%2Freklama55%2Fmain%2Fdocs%2Freklama5.openapi.yaml)** ·
[View the YAML](./reklama5.openapi.yaml)

Swagger Editor loads the specification from `main`. To preview local changes, import the YAML
file from your checkout. The reference covers upstream requests and responses, including account
operations and the separate image upload host.

To try a public read, expand `GET /GetTotalAdCount`, select **Try it out**, then **Execute**.
Reklama5 currently omits the CORS header that would let Swagger Editor read this response.
Copy the generated curl command into a terminal or import the YAML into Postman Desktop
to run requests locally. Use a local client for credentials and account operations.

For reklama55’s normalized, read-only API, see [the public API reference](./api.md).

## Integration principles

- **Treat the service with respect.** Cache lookups, searches and taxonomy, cap upstream calls per
  request, keep request bodies and timeouts bounded, and never build a full-catalog crawler.
- **Keep data fresh and clear.** Fetch data from known read endpoints and normalize it at the
  server boundary; listing content is third-party data and is never injected as raw HTML.
- **Stay read-only in public surfaces.** Public REST `/api/v1/*`, `/mcp`, WebMCP tools and discovery
  files expose reads only. No account, write or seller-contact endpoints are exposed there.
- **Link back to the official source.** Ad pages link to the original Reklama5 listing, and account
  deletion, premium features and payments remain on the official Reklama5 site.

## Public read endpoints used

The site reads normalized data from the Reklama5 API at `https://reklama5.mk/apiWeb/`.

| Endpoint | Used for | Notes |
| --- | --- | --- |
| `GET Search` | Search results | Supports query, category, city, price range, sort and category property filters; 45 items per page. |
| `GET GetSearchProperties?catId={id}` | Category-specific filters | Returns filter controls; some categories have no controls (empty schema). Controls, ranges and dependent options are normalized server-side and cached. |
| `GET GetAdById/{id}` | Ad detail and row enrichment | Returns ad fields, property list, image lists, location, price context inputs and seller details. Missing ads are mapped to a not-found response. |
| `GET GetCategories` | Category taxonomy | Flat category rows with `id`, `parentId`, `title`, `rank`, `hasChilds` and `level`; the tree is built by `parentId`, never by title. |
| `GET GetCities` | City and municipality choices | Includes hierarchy and coordinates. |
| `GET GetHomePageAds` | Home featured/latest strips | Returns a small set of home listings. |
| `GET GetTotalAdCount` | Live listing count | Returns the count shown in the home summary. |
| `GET GetImages?adId=` | Ad images when needed | Detail responses already include image lists. |
| `GET GetPremiumUserInfo?id={userId}` | Premium seller profile and listings | Public profile fields, category focus, `totalAds` and compact ad rows (`adId`, date/time, image, title, price string, city, category) in `values` — only populated for Premium sellers. Non-Premium users return profile fields with `totalAds: 0` and `values: []`; no public endpoint exposes a private seller's other ads. The endpoint omits `isVerified`/`isCompany`/social fields, so a seller page merges identity flags and socials from one cached `GetAdById` lookup. |

### Search and filter behaviour

- Category and city filters are hierarchical: selecting a parent includes its children, and search
  rows can include a Skopje municipality under the city of Skopje.
- Search rows may contain small HTML fragments in `subTitle`; the normalizer strips HTML and splits
  the text into safe plain spec segments.
- Prices can be numeric strings (with European-style thousands separators) or negotiable labels.
  Currency handling and display conversion are explicit in the app (pegged at 61.5 MKD/EUR).
- After taxonomy resolution, deterministic price plausibility normalization treats implausibly low
  fixed prices for the listing's category family (general `<= €1`, vehicles `< €100`, real estate
  `< €500`, electronics `< €10`, excluding parts/accessories/tyres/equipment categories) and
  unmistakable absurd high sentinels as invalid placeholders, replacing them with `negotiable`
  (`amount: null`, currency preserved, `previousAmount: null`). USD/UNKNOWN prices only reject the
  extreme general high ceiling. This is display normalization, not statistical outlier analysis;
  local saved snapshots reapply the same rule during sanitization.
- Ad detail `adProperties` carry both the raw `value` (option id or numeric value) and display
  `valueDesc`; normalized specs preserve the display `value` and expose the raw value as optional
  `valueId` when distinct, so structured comparable cohorts can map detail specs back to category
  filter option values without label guessing.
- Home dates, search dates and ad-detail dates arrive in different string formats. They are parsed
  carefully and rendered in `Europe/Skopje` so server and browser output stay consistent.
- Detail image URLs may be protocol-relative; only allowlisted Reklama5/R5 image hosts are rendered.
- Open Graph and MCP fetch public photo files directly from allowlisted HTTPS photo hosts using
  `listing-photo.server.ts`. The API container proxy does not serve static photos. MCP validates
  `/photos/` paths, strips query strings and fragments, and does not persist image bytes.
- Photo variants are fixed upstream and much smaller than their names suggest: observed `small`
  100×75 (portrait 56×75), `medium` 200×150 (112×150) and `big` 640×480 (360×480). `big` is the
  largest variant served, so list surfaces paint a fast preview and progressively upgrade to `big`
  instead of treating `medium` as a display-resolution source.
- Seller logo paths can be relative or placeholder paths; they are validated before use and fall
  back to initials in the UI. The profile endpoint's `profilePicture`/`coverPicture` use the same
  allowlisted image normalization.
- `GetAdById` `userDetails` also carries seller `description`, `slogan`, `address`, website/social
  URLs, `OnViber`/`OnWhatsup`, `premiumAdsCount` and up to four `latestAds` rows (Premium sellers
  only; the current ad is excluded client-side). Only `address` for company sellers is displayed;
  social URLs must stay on the expected network host, and private street addresses are not shown.
- Compact seller-ad price strings (`"3.000 МКД"`, `"40 €"`, `"По договор"`) are parsed into the
  shared `Price` shape so currency conversion/formatting stays consistent.
- Seller profile pages are web-only, `noindex, follow`, cached briefly and paginated in the UI;
  public REST/MCP surfaces keep their explicit seller identity allowlist and never expose seller
  contact details, bios, socials or listing previews.

## Filter schema survey

The category tree and filter schemas are read from the API and cached; they are not hardcoded.
Notes for contributors working on filters:

- The observed taxonomy has four levels. Build the tree from `parentId`/`rank` fields, never titles.
- `GetSearchProperties?catId=` returns no controls for many categories. Parent categories can have
  an empty schema while children have filters, so the UI offers child drill-down instead of
  synthesizing a merged parent schema.
- Range controls exist as `_from` / `_to` pairs (for example `f42_from` / `f42_to`). Arbitrary
  numeric values are accepted by the API even when presets are also shown.
- Dependent options exist: car model options carry a `parentId` matching brand option values.
  Treat dependency as a UX rule (brand required, model resets when brand changes) rather than an API
  constraint.
- Multi-select controls behave as single-select in practice; the UI degrades safely to one value
  rather than sending misleading repeated values.
- There are no facet counts in search responses. The app never invents per-option hit counts; it
  shows only overall totals returned by the API.
- Some schemas are rich (cars, houses/villas, apartments, phones, desktops, laptops, tablets, TVs,
  cameras, fashion, bicycles, jobs), while many long-tail branches return only category tiles.
- Because upstream `rank` is inconsistent, display order uses deterministic editorial priors in
  `src/lib/ordering.ts` and `src/lib/ordering-priors.ts`, with `rank` as the final tiebreak. These
  priors are presentation choices, never market statistics.

The app also verifies read-only brand seeds against live filter option values and uses a
generated category icon manifest covering the observed taxonomy. Unknown or new categories fall
back to family keyword rules and finally `other.svg`; new subject glyphs follow the asset rules in
`docs/design.md`.

## Transport

All Reklama5 calls go through `src/server/upstream/client.server.ts`; services never depend on the
active transport.

- **Direct (local development):** `UPSTREAM_TRANSPORT=direct` in an ignored `.dev.vars` calls the
  API directly for dev loops.
- **Proxy (deployments):** `UPSTREAM_TRANSPORT=proxy` routes requests through the
  `REKLAMA5_PROXY` Cloudflare Container binding owned by `Reklama5ProxyContainer`. The container is a
  small stdlib-only Python HTTP/1.1 proxy (`containers/upstream-proxy/server.py`) that accepts only
  GET/POST for `https://reklama5.mk/apiWeb/...` plus POST only for the exact upload URL
  `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query string). It requires a shared
  `x-proxy-token` header, follows no redirects, and bounds request/response sizes and timeouts.
- Both transports enforce the same URL and method allowlist. `UPSTREAM_PROXY_TOKEN` is a Worker
  secret and is passed to the container at start; it is never exposed to browsers or logs.
- Deployments use a shared container for upstream access to keep costs and connection behaviour
  predictable. After a deploy, container provisioning can take a few minutes before requests
  succeed.

## Accounts and writes

Optional account and posting features in the experiment use a same-origin server-side BFF at
`/api/v1/account/*`:

- The browser talks only to the Worker. The Worker holds a server-side session, forwards sign-in,
  profile, sync, messaging and posting actions to Reklama5, and keeps the Reklama5 session token
  encrypted at rest in D1. Passwords are forwarded once over HTTPS and are never stored by
  reklama55.
- Session cookies are host-only `__Host-` cookies with `HttpOnly`, `Secure` and `SameSite=Lax`.
  Mutations require both a same-origin `Origin` and a custom CSRF header. Account responses are
  `Cache-Control: no-store`, and account routes are excluded from CORS, OpenAPI, `/mcp` and public
  rate-limit buckets.
- Sign-in, registration, password recovery, password change, profile updates, favorites, saved
  searches, messages, my ads, posting/editing and image uploads are available in the app UI.
  Account deletion, premium subscriptions/payments and social OAuth remain on the official
  Reklama5 site.
- New ads use `GetUserInfo` on entry and return. An explicit `canAddItem: true` takes
  precedence; otherwise `isVerified: false` prompts for [profile verification](https://m.reklama5.mk/Profile/Verifikacija).
  A posting denial alone does not prove a payment is due. Missing flags remain unknown.
  [Reklama5 explains paid verification](https://m.reklama5.mk/Help/HelpUserVerifier) separately
  from Premium and email verification. No specific rejection code is documented: the BFF
  recognizes HTTP 402 and profile verification/payment wording on unsuccessful creates;
  other rejections offer a verification link without asserting a fee. A create without a
  positive ad ID is unconfirmed; retain the draft and check My ads before retrying.
- Account and write operations are intentionally not exposed through WebMCP, `/api/v1` or `/mcp`.

See `docs/security.md` for session storage, CSRF, rate limits and logging controls.

## Observed behaviour and limitations

These product behaviours are documented so contributors understand the UI and error handling:

- Updating a posted ad keeps the original title at Reklama5; the edit UI locks the title and lets
  the other fields and images update.
- Sending an empty optional profile field may not clear the stored value at Reklama5; the profile
  UI notes this limitation.
- Forgot-password sends a newly generated password by email rather than a reset link. The UI
  explains this before the user continues.
- Tiny or invalid image uploads are rejected by the service; the BFF accepts only JPEG, PNG or
  WebP up to 6 MB with magic-byte checks, one image per request. HEIC/HEIF support is local to
  the posting UI: it converts to JPEG before this upload. No HEIC bytes or AI drafting requests
  are forwarded to the Reklama5 image endpoint.
- Listing pages include a prominent safety note and encourage verifying details with the seller.
  reklama55 does not process payments, hold listings, or guarantee third-party listing accuracy.

## Data and attribution

reklama55 has no ads, subscriptions, fees, paid placements, sale of data, or plans to monetize.
Promoted labels in the UI reflect Reklama5's listing data only. For the authoritative source and
all account or paid services, use the official [Reklama5 site](https://reklama5.mk).
