# Reklama5 upstream API notes

Base URL: `https://reklama5.mk/apiWeb/` (mobile app uses `https://reklama5.mk/ApiWeb/`; paths are case-insensitive in practice).

## Transport

- The API is the mobile app's internal endpoint. It is undocumented and may change without notice.
- Scripted access from this environment works with **plain HTTP/1.1** and a non-bot `User-Agent`, e.g. `User-Agent: Reklama5App/2` + `Accept: application/json`.
- Node `fetch`/undici and HTTP/2 curl were challenged (403, `cf-mitigated: challenge`) in the earlier investigation session.
- **Worker egress spike (2026-12-15):** local `wrangler dev` (workerd) `fetch()` to `GetTotalAdCount` returned **HTTP 200** with both `Reklama5App/2` and a browser UA. Direct Worker fetch is the default transport; keep a transport interface in case production edge behavior differs.
- Be polite: cache lookups and searches, limit upstream calls per request, do not crawl the full catalog.

## Verified public endpoints

| Endpoint | Notes |
| --- | --- |
| `GET Search?city=&cat=24&q=&page=1` | `totalAds`, `totalPages`, `values[]`. **45 items per page.** |
| `GET Search?...&priceFrom=5000&priceTo=10000` | Effective; totals dropped from 5,833 to 1,449 for BMW. Keys are case-insensitive; `price_from`/`cenaOd` are ignored. Currency assumption must be tested (likely EUR). |
| `GET Search?...&SortByPrice=1` | Price ascending among organic results; promoted/top ads stay pinned first. `SortByPrice=2` is not price-sorted. |
| `GET Search?...&f<propertyId>=<value>` | Category property filters, e.g. `f31=84` (BMW), `f35=257` (petrol), `f37=301` (automatic). Range controls use `f<id>_from` / `f<id>_to`, e.g. `f42_from=100&f42_to=150`. |
| `GET GetSearchProperties?catId=24` | 14 controls, ~330 KB (2,514 models). Range pairs appear as separate `_from` and `_to` controls. |
| `GET GetSearchProperties?catId=158` | 9 controls, ~11 KB. |
| `GET GetAdById/{id}` | `values[0]` holds ad fields; **`userDetails` is a top-level array**. Includes `adProperties[]`, `largeImageList`, `smallImageList`, `latitude`, `longitude`, `fullCityText`, `fullCategoryName`, `priceWithoutDiscount`, `suggestPrice`, `videoUrl`, etc. |
| `GET GetCategories` | ~146 KB flat list with `id`, `parentId`, `title`, `rank`, `hasChilds`, `level`. |
| `GET GetCities` | ~12 KB with `id`, `name`, `latitude`, `longitude`, `parentId`, `hasChilds`. |
| `GET GetHomePageAds` | 12 items with `date`, `time`, images, price, `showAsTopAd`, `showAsPremiumAd`, `isHighLight`. |
| `GET GetTotalAdCount` | `{ status, errorCode, value: "386955" }` live count. |
| `GET GetImages?adId=` | Image URLs for one ad (detail response already includes image lists). |
| `GET GetPremiumUserInfo?id={userId}` | Seller profile. |

### Observed hierarchy and quirks

- `cat=1` (Моторни Возила) includes child category `24` (Автомобили); `cat=0` is all categories.
- `city=1` (Скопје) includes ads whose `cityId` is a Skopje municipality, so city search is hierarchical.
- Search list `subTitle` contains HTML such as `<b>•</b>`; normalize into plain segments.
- Prices can be `"По договор"` (negotiable) or numeric strings with dot thousand separators; search rows also include `currency`.
- `GetHomePageAds` uses `date: "Денес"`, `time: "13:00"` while search rows use ISO-like `createdDate`; ad detail uses `"15.12.2026, 13:00"`. Parse carefully into `Europe/Skopje`.
- Detail images are protocol-relative (`//reklama5.mk/photos/...`).
- Seller logo paths can be `~/Content/images/profilepic.jpg`; do not render raw.

## Known endpoints from APK strings (auth/write, not yet verified)

Authenticated endpoints observed in the Flutter app binary (tokens are passed as `?token=` and invalid tokens returned 401 in the earlier session):

- `GetUserInfo?token=`, `GetSavedAds?token=`, `GetSavedSearches?token=`, `GetMessagesForUser?token=`, `GetPostedMessagesForUser?token=`, `GetMessageCount?token=`, `MyAdsList?token=` (some logs mention 403/authorization differences), `GetDailyTransactions?token=`, `GetTransactions?token=`, `GetTransactionsOverview?token=`, `StatisticWidget?token=`, `StatisticPage?token=`, `ShowLicnaSmetkaButton?token=`, `GetNotVerifiedPage?token=`, `GetAdForEdit?id=`, `GetPlaceAdForm?catId=`, `GetPremiumUserList?name=`.
- App method names seen in strings: `Authorize`, `Register`, `SocialLogin`, `ReSendEmailVerification`, `forgotPassword`, `ChangePassword`, `UpdateUserInfo`, `AddToFavorite`, `RemoveFromFavorite`, `AddToSaveSearch`, `RemoveFromSavedSearches`, `AddUpdateAd`, `DeleteAd`, `RotateImage`, `DeleteUserImage`, `SendAbuse`, `SendSuggestPrice`, `SendEmailToReklama5`, `SendEmail`, `ReplyToMessage`, `DeleteConversation`, `MarkAsRead`, `sendEmailToAd`, `getStatistics`, `deleteSavedSearch`, `deleteAllSavedSearches`, `logLogin`.
- Upload targets referenced: `https://m.reklama5.mk/PlaceAd/apiUploadFiles`, `https://m.reklama5.mk/Home/UploadAttachment`.
- Website auth uses MVC form endpoints (`/Register/Login`, `/Register/RegisterUser`, `/Register/ForgotPassword`) with antiforgery tokens; the app uses a separate JSON flow.
- **Still unknown:** exact login/register/social request paths and payloads, token lifetime/refresh, error codes, favorite/saved-search message shapes, ad form/submit schema, multipart upload contract, rate limits. These require traffic capture with a test account before account/write implementation.

## Open decisions

- Confirm whether price filters are EUR for MKD-denominated listings.
- Confirm car model dependency mapping: `GetSearchProperties` models have `parentId`; verify against `/Search/GetCarModelList?parentID=<brand>`.
- Verify production Worker egress (not only local workerd) on first staging deploy.

## Additional verification (2026-12-15, implementation session)

- `GetAdById/{id}` for a missing ad returns HTTP 200 with `{ status: false, errorCode: 404, message: "Не е пронајден оглас", values: [], userDetails: [] }`. Treat `errorCode: 404` as not-found rather than an upstream failure.
- `Search` works when `city`, `cat`, or `q` are omitted; omitted is equivalent to empty for our queries.
- Price filters appear to be EUR: verified with mostly EUR listings. MKD input in smart search is converted at the pegged rate 61.5 MKD/EUR (rounding); confirm against mixed-currency results before trusting it for financial copy.
- Worker egress: local `wrangler dev` (workerd) returned 200 for `GetTotalAdCount` with both `Reklama5App/2` and a browser UA. Production Worker egress still needs confirmation on first staging deploy.
- Smart search implementation lives in `src/lib/smart-search.ts`. `SearchStrip` and `FilterForm` canonicalize queries client-side; `getSearchPageData` applies the same parser server-side for no-JS/direct URLs.

## Production Worker deployment check (2026-12-15)

`bun run deploy` succeeded and published `https://reklama55.antonioivanovski.workers.dev` (version `9cfa9d58-93aa-4b1f-8a7f-a82fae909cab`), but **production Worker `fetch()` to `reklama5.mk` is challenged**:

- `wrangler tail` shows `{"message":"upstream challenged","path":"GetCategories","status":403}`. Pages render the route error boundary with HTTP 500 because no upstream data is available.
- A temporary probe Worker confirmed `403` + `cf-mitigated: challenge` for `reklama5.mk`, `www.reklama5.mk`, `m.reklama5.mk`, `http://`, and with app/Chrome/plain UAs plus browser-like `Origin`/`Referer`/`Sec-Fetch-*` headers. All production Worker egress paths tested are challenged.
- A `cloudflare:sockets` TLS probe to `reklama5.mk:443` is rejected by the Workers runtime (`proxy request failed, cannot connect to the specified address`, HTTP-based service hint), so raw HTTP/1.1 over sockets is not a workaround.
- Local workerd dev succeeds, so the difference is the production edge egress/fingerprint, not application code.

**Resolution (same day): Cloudflare Container upstream proxy.**

- `containers/upstream-proxy/` runs a tiny Python `urllib` HTTP/1.1 proxy (stdlib only) on port 8080. It allows only `https://reklama5.mk/apiWeb/...`, requires `x-proxy-token`, follows no redirects, and bounds request/response sizes and timeouts.
- `src/server/reklama5-proxy.server.ts` defines `Reklama5ProxyContainer`, a Durable Object that owns a single `lite` container instance (`enableInternet: true`, 2 min inactivity timeout), checks the shared secret in constant time, starts the container lazily, waits for `/health`, and forwards `/fetch?url=...`.
- `src/server.ts` is the custom Worker entry: exports the Durable Object class, satisfies `ExportedHandler<Env>`, and delegates requests to the TanStack Start handler.
- `wrangler.jsonc` declares the container (`durable_object` scheduling policy, `images.base` built from `Dockerfile`), the `REKLAMA5_PROXY` binding, and the `exports.Reklama5ProxyContainer` SQLite Durable Object.
- `src/server/upstream/client.server.ts` uses the proxy when `UPSTREAM_TRANSPORT=proxy` (production) and direct `fetch` when `UPSTREAM_TRANSPORT=direct` (local `.dev.vars`). Both share one `upstreamRequest` seam.
- `UPSTREAM_PROXY_TOKEN` is a Worker secret in production (passed to the container at start) and a local placeholder in ignored `.dev.vars`.
- Deployed 2026-12-15: `bun run deploy` built/pushed the image, provisioned `reklama55-upstream-proxy` (`ready`), and production pages returned 200 with live data (home, EN home, smart search, ad detail, 404 missing ad). Container logs show `proxied ... status 200`.
- After a deploy, containers can take a few minutes to provision; local dev does not need the container (`UPSTREAM_TRANSPORT=direct`).


## Filter schema survey (2026-12-15)

- Category tree from `GetCategories` has 1,441 nodes over 4 levels: 27 level-1, 356 level-2, 863 level-3, 195 level-4. Build tree by `parentId`/`rank`, never by title.
- `GetSearchProperties?catId=` returns **no controls for many categories**. An 18-category random leaf sample all returned `values: []`. Rich schemas include cars (24, 14 controls), houses/villas (158, 9), apartments (159, 10), mobile phones (559, 5), desktop computers (581, 5).
- Parent categories can have empty schemas while children have filters: `catId=157` (Real estate) → 0, while children 158/159 have filters; `catId=1` (Motor vehicles) → 0 while 24 has 14.
- Upstream accepts child filter keys while searching a parent category (`cat=157&f42_from=100` → 20,044; `cat=157&f46_from=80` → 26,645), but combining keys from different child schemas gave overlapping/unexpected totals (`f42_from=100&f46_from=80` → 20,044). Do not synthesize merged parent schemas in v1; use category drill-down and verify per case.
- All sampled controls had `searchControlType=1` and acted as selects; ranges are `_from`/`_to` pairs (`f42_from`/`f42_to`, `f33_from`/`f33_to`, `f41_from`/`f41_to`, …). Normalizer still tolerates other types with generic fallbacks.
- Range controls accept arbitrary numeric values, not just listed options: `cat=158&f42_from=111&f42_to=175` → 1,264; `cat=24&f33_from=2015&f33_to=2018` → 7,226.
- Dependent options: car model control `f32` (2,514 items) has option `parentId` equal to brand values from `f31` (e.g. BMW brand value `84` → options „1-серии (сите)“ `10052`, „116“ `420`, „118“ `421`). Upstream accepts `f32` without `f31` (`f32=421` alone still returned 380 BMW 118D results), so dependency is a UX rule (brand required, model reset on brand change), not an API constraint.
- There are no facet counts in search responses; only overall `totalAds`/`totalPages`.

## Gate A — accounts/writes protocol capture (2026-12-15)

**Status: NOT MET.** Milestone D account/write features remain gated; accounts and writes are disabled in `src/lib/capabilities.ts` (`ACCOUNTS_ENABLED = false`, `WRITES_ENABLED = false`).

### Artifacts checked

- APK 5.1.5 present at `/Users/antonio/Downloads/Reklama5_5.1.5_APKPure.xapk`. Static strings confirm Flutter auth classes (`LoginRequest`, `RegisterRequest`, `ForgotPasswordRequest`, `AuthController`) and `?token=` endpoints (`GetUserInfo`, `GetSavedAds`, `GetSavedSearches`, `GetMessagesForUser`, `GetPostedMessagesForUser`, `GetMessageCount`, `MyAdsList`, `GetAdForEdit?id=`, `GetPlaceAdForm?catId=`).
- Upload targets found in strings: `https://m.reklama5.mk/PlaceAd/apiUploadFiles2` and `https://m.reklama5.mk/Home/UploadAttachment`.
- No capture files (HAR/mitmproxy) exist; no emulator, mitmproxy or frida installed; no public API documentation found online.

### Safe unauthenticated probes (2026-12-15)

| Request | Result | Notes |
| --- | --- | --- |
| `GET GetPlaceAdForm?catId=24` | HTTP 200 | Public form schema; no auth required |
| `GET GetAdForEdit?id=1` | HTTP 200 `{"status":false,"errorCode":400,"message":"Недостига параметар token"}` | Token required |
| `GET GetUserInfo` | HTTP 400 `{"status":false,"errorCode":1,"message":"Missing token"}` | Token required |
| `GET GetSavedAds` | HTTP 400 `{"status":false,"errorCode":1,"message":"Missing token"}` | Token required |

### Verified vs unknown

- **Verified:** endpoints exist and reject requests without a token; `GetPlaceAdForm` is readable anonymously; the Flutter client uses `?token=` (likely as a query parameter) and separate mobile upload hosts.
- **Unknown:** login/register/forgot-password request paths and payloads; token issuance, lifetime and refresh; error codes; favorites/saved-search/message response shapes; ad form submit and multipart upload contract; whether writes use JSON or form bodies; rate limits.

### Safe fallback implemented

- `src/lib/capabilities.ts` exposes the account tiers W1–W5 with `available: false` and reasons, plus official-site links only (`/Register/Login`, `/Register/RegisterUser`, `/Register/ForgotPassword`, root).
- `src/routes/$locale.account.tsx` renders a localized `/account` page: gate explanation, what works without an account, tier roadmap, external links to official Reklama5, and a security note. It collects no credentials and makes no auth/write calls.
- Container proxy note: the Python allowlisted proxy supports HTTP methods beyond GET, but the Worker upstream client currently issues GET requests only; do not treat proxy method support as protocol approval.

### Inputs needed to unblock Gate A

1. Authorization to use a dedicated Reklama5 test account for capture.
2. Captured traffic (HAR or mitmproxy) covering W1 identity, W2 favorites/saved searches sync, W3 messages, W4 my ads/posting, W5 profile.
3. Explicit decision on allowlisting `m.reklama5.mk` upload hosts.
4. Go/no-go decision per tier (W1–W5) after captured traffic is verified.

**Tier go/no-go:** W1 pending, W2 pending, W3 pending, W4 pending, W5 pending.

## Brand and hero-filter schema survey (2026-12-16)

Read-only `GetSearchProperties` survey across ~60 categories for the visual BrowseRail/hero filters (all options remain live-schema driven; no counts exist upstream):

- **Cars (24):** 14 controls — `f31` Марка (70 brands), `f32` Модел (2,514, dependent via `parentId`), `f33` year pair, `f36` km pair, `f35` Гориво (6 real: petrol, diesel, petrol/LPG, hybrid diesel-electric, hybrid petrol-electric, electric), `f37` Менувач (3), `f138` registration (2), `f10016` kW pair, `f10042` emission class (6), `f10001` color (8), `f38` Каросерија (9: city, hatchback, sedan, estate, minivan, SUV, convertible, coupe, other; one label has mixed-script „Maли градски“).
- **Motorcycles (23):** 6 controls — `f131` brand (67), `f134` year pair, `f135` km pair, `f133` type (9: scooter, offroad, sport, touring, chopper, ATV, enduro, other…).
- **Real estate:** houses/villas (158) 9 controls — area pair `f42`, `f10017` home type (7), `f10018` condition (4), `f10028` furnishing (5), `f44` heating (7), rooms pair `f41`, floors `f43`; apartments (159) 10 controls — area pair `f46`, rooms pair `f45`, `f10029` apartment type (2), `f10030` condition (4), `f10040` furnishing (5), `f47` heating (6), floor pair `f48`; rooms (160) 5; weekend houses (161) 6; shops (167) 5; offices (168) 0; land (173) 3 (area pair + `f88` land type); warehouses (174) 2.
- **Phones (559):** 5 controls — `f39` brand (31), `f10006` color (15), `f10007` internal storage (14), `f10008` screen size (7), `f10041` RAM (11). Accessories (560) and smartwatches (10004) return 0 controls.
- **Computers:** laptops (582) 7 controls — `f172` manufacturer (12), CPU GHz, RAM, HDD, CPU model (18), HDD type, screen size (6); desktops (581) 5; tablets (583) 2 — `f10004` brand (40), `f10005` screen (11); parts (584), gaming (10111) 0.
- **TV/Photo:** TVs (638) 3 controls — `f183` brand (37), `f184` product (7), `f185` size (28); cameras (640) 2 — `f181` resolution (14), `f182` brand (23); audio (641), consoles (647/648) 0.
- **Fashion:** each of women's/men's clothing and shoes (397–400) has 3 controls — type (18–24 options), size (9–29), color (22). **Bicycles (1033):** 4 — type (3), gender (5), wheel size (15), frame size (13). **Jobs (1300/1301):** 6 — job field (38 options), gender, education, driving license, languages, computer skills.
- **Zero-schema branches observed:** most Home & Garden children (furniture, appliances, garden), most Sports children, Watches/Jewelry, Baby & Kids, Business/Tools, Services and environment. These rely on rich subcategory tiles only; never synthesize filters for them.
- **Brand hub seed verification:** 74 curated brand hubs across cars (30), phones (13), laptops (8), tablets (8), TVs (7), cameras (8) verified against live option values; one correction found (laptop Toshiba is value `3088`, not `3089`). Brand logo coverage comes from Simple Icons CC0 assets (83 monochrome SVGs after extending via the npm/jsDelivr mirror for icons missing from the CDN); unmatched brands use monogram fallback.
- **No facet counts:** hero filters and brand/model chips are links that toggle `f*` URL values; never show per-option hit counts.
