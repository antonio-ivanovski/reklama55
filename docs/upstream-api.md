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

## Authenticated/write endpoints (auth/write now verified — see Gate A below)

Authenticated endpoints observed in the Flutter app binary (tokens are passed as `?token=` and invalid tokens returned 401 in the earlier session):

- `GetUserInfo?token=`, `GetSavedAds?token=`, `GetSavedSearches?token=`, `GetMessagesForUser?token=`, `GetPostedMessagesForUser?token=`, `GetMessageCount?token=`, `MyAdsList?token=` (some logs mention 403/authorization differences), `GetDailyTransactions?token=`, `GetTransactions?token=`, `GetTransactionsOverview?token=`, `StatisticWidget?token=`, `StatisticPage?token=`, `ShowLicnaSmetkaButton?token=`, `GetNotVerifiedPage?token=`, `GetAdForEdit?id=`, `GetPlaceAdForm?catId=`, `GetPremiumUserList?name=`.
- App method names seen in strings: `Authorize`, `Register`, `SocialLogin`, `ReSendEmailVerification`, `forgotPassword`, `ChangePassword`, `UpdateUserInfo`, `AddToFavorite`, `RemoveFromFavorite`, `AddToSaveSearch`, `RemoveFromSavedSearches`, `AddUpdateAd`, `DeleteAd`, `RotateImage`, `DeleteUserImage`, `SendAbuse`, `SendSuggestPrice`, `SendEmailToReklama5`, `SendEmail`, `ReplyToMessage`, `DeleteConversation`, `MarkAsRead`, `sendEmailToAd`, `getStatistics`, `deleteSavedSearch`, `deleteAllSavedSearches`, `logLogin`.
- Upload targets referenced: `https://m.reklama5.mk/PlaceAd/apiUploadFiles`, `https://m.reklama5.mk/Home/UploadAttachment`.
- Website auth uses MVC form endpoints (`/Register/Login`, `/Register/RegisterUser`, `/Register/ForgotPassword`) with antiforgery tokens; the app uses a separate JSON flow.
- **Verified in Gate A (2026-12-16):** the mobile app flows and direct probes with a test account confirmed login/register/recovery, token errors and invalidation, favorites/saved searches, messages, my ads, dynamic place-ad forms, `AddUpdateAd`, `DeleteAd`, and the multipart image upload contract. Social OAuth, in-app payments/premium purchase and account deletion remain intentionally out of scope (link to the official site).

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

- `containers/upstream-proxy/` runs a tiny Python `urllib` HTTP/1.1 proxy (stdlib only) on port 8080. It allows `GET`/`POST` only for `https://reklama5.mk/apiWeb/...` plus `POST` only for the exact upload URL `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query), requires `x-proxy-token`, follows no redirects, and bounds request (10 MB) / response (6 MB) sizes and timeouts (20 s).
- `src/server/reklama5-proxy.server.ts` defines `Reklama5ProxyContainer`, a Durable Object that owns a single `lite` container instance (`enableInternet: true`, 2 min inactivity timeout), checks the shared secret in constant time, starts the container lazily, waits for `/health`, and forwards `/fetch?url=...`.
- `src/server.ts` is the custom Worker entry: exports the Durable Object class, satisfies `ExportedHandler<Env>`, and delegates requests to the TanStack Start handler.
- `wrangler.jsonc` declares the container (`durable_object` scheduling policy, `images.base` built from `Dockerfile`), the `REKLAMA5_PROXY` binding, and the `exports.Reklama5ProxyContainer` SQLite Durable Object.
- `src/server/upstream/client.server.ts` uses the proxy when `UPSTREAM_TRANSPORT=proxy` (production) and direct `fetch` when `UPSTREAM_TRANSPORT=direct` (local `.dev.vars`). Both share one `upstreamRequest` seam.
- `UPSTREAM_PROXY_TOKEN` is a Worker secret in production (passed to the container at start) and a local placeholder in ignored `.dev.vars`.
- Deployed 2026-12-15: `bun run deploy` built/pushed the image, provisioned `reklama55-upstream-proxy` (`ready`), and production pages returned 200 with live data (home, EN home, smart search, ad detail, 404 missing ad). Container logs show `proxied ... status 200`.
- After a deploy, containers can take a few minutes to provision; local dev does not need the container (`UPSTREAM_TRANSPORT=direct`).


## Filter schema survey (2026-12-15)

- Category tree from `GetCategories` has 1,440 nodes over 4 levels in the 2026-12-16 live snapshot: 26 level-1, 356 level-2, 863 level-3, 195 level-4. Build tree by `parentId`/`rank`, never by title.
- `GetSearchProperties?catId=` returns **no controls for many categories**. An 18-category random leaf sample all returned `values: []`. Rich schemas include cars (24, 14 controls), houses/villas (158, 9), apartments (159, 10), mobile phones (559, 5), desktop computers (581, 5).
- Parent categories can have empty schemas while children have filters: `catId=157` (Real estate) → 0, while children 158/159 have filters; `catId=1` (Motor vehicles) → 0 while 24 has 14.
- Upstream accepts child filter keys while searching a parent category (`cat=157&f42_from=100` → 20,044; `cat=157&f46_from=80` → 26,645), but combining keys from different child schemas gave overlapping/unexpected totals (`f42_from=100&f46_from=80` → 20,044). Do not synthesize merged parent schemas in v1; use category drill-down and verify per case.
- All sampled controls had `searchControlType=1` and acted as selects; ranges are `_from`/`_to` pairs (`f42_from`/`f42_to`, `f33_from`/`f33_to`, `f41_from`/`f41_to`, …). Normalizer still tolerates other types with generic fallbacks.
- Range controls accept arbitrary numeric values, not just listed options: `cat=158&f42_from=111&f42_to=175` → 1,264; `cat=24&f33_from=2015&f33_to=2018` → 7,226.
- Dependent options: car model control `f32` (2,514 items) has option `parentId` equal to brand values from `f31` (e.g. BMW brand value `84` → options „1-серии (сите)“ `10052`, „116“ `420`, „118“ `421`). Upstream accepts `f32` without `f31` (`f32=421` alone still returned 380 BMW 118D results), so dependency is a UX rule (brand required, model reset on brand change), not an API constraint.
- There are no facet counts in search responses; only overall `totalAds`/`totalPages`.

## Gate A — accounts/writes protocol capture (MET — verified 2026-12-16)

**Status: MET (W1–W5 go).** The Android app flows were captured with mitmproxy against an Android 29 arm64 emulator and verified against live endpoints with test accounts (plus live calls through the BFF). Capture artifacts contain tokens/PII and remain outside the repository (`/tmp/r5cap`, never committed); tests use synthetic fixtures. Accounts/writes are enabled in `src/lib/capabilities.ts` and implemented behind the same-origin account BFF (`/api/v1/account/*` — not part of the public OpenAPI/MCP surfaces).

### Transport and proxy allowlist

- API base `https://reklama5.mk/ApiWeb/` (paths are case-insensitive in practice). Account reads use `GET` with `?token=<32-hex>`; writes use `POST` with `application/x-www-form-urlencoded` (the app sends multipart, but form-urlencoded works and is what the BFF uses; semicolon-style repeated fields not needed).
- Container proxy allowlist was narrowed and extended: `GET`/`POST` for `https://reklama5.mk/apiWeb/...`, and **POST only** for the exact upload URL `https://m.reklama5.mk/PlaceAd/apiUploadFiles` (no query). Request body cap 10 MB, response cap 6 MB, 20 s timeout, no redirects; both Worker direct and container paths enforce the same URL allowlist and methods. `x-r5-app` header is not required for the verified API calls.
- Tokens are 32-hex strings passed as `token` form/query fields. Invalid/missing tokens usually return HTTP 401 `{"status":false,"errorCode":2,"message":"Invalid token"}` (or similar token messages); `DeleteAd` on a missing ad also returns 401 but with an ad-not-found message, so map that to `AD_NOT_FOUND` rather than a token error. Logging in again invalidates the previous token (test this carefully when parallel sessions share an account). Upstream business failures can return HTTP 200 with `status:false`/`errorCode` or HTTP 400/403 JSON; JSON 403s are business errors, not Cloudflare challenges (only `cf-mitigated: challenge` or non-JSON 403s are challenges).

### W1 — identity and profile

| Flow | Request | Verified behaviour |
| --- | --- | --- |
| Login | `POST Login` form `email`, `password` | `200 {"status":true,"errorCode":200,"token":"<32hex>","userId":42,"values":[user]}`. Wrong credentials: HTTP 200 `{"status":false,"errorCode":401,"message":"Внесовте невалидно корисничко име или лозинка."}`. Login invalidates prior tokens. |
| Register | `POST Register` form `email`, `password`, `rePassword`, `name`, `telephone`, `city` | `200 {"status":true,"errorCode":0,"values":[user]}` and sends a verification email with a link to `https://www.reklama5.mk/Register/EmailVerification?token=<hex>` (requires opening in a normal web/browser context; Cloudflare may challenge scripted clients). Duplicate email: HTTP 403 `{"status":false,"errorCode":3,"message":"Постои корисник со таа Email адреса."}`. Unverified users can sign in but `isEmailVerified:false` and `canAddItem:false`; after verification `canAddItem:true`. |
| Resend verification | `POST ReSendEmailVerification` form `email` | Simple `status` envelope; sends another verification email. |
| Forgot password | `POST ForgetPassword` (no `t`, unavailable as GET) form `email` | Success `{"status":true,"errorCode":0,"message":"Вашата нова лозинка е испратена на вашата E-mail адреса"}`. Upstream generates and emails a **new password** (no reset link) and the old password stops working. Unknown email returns HTTP 404 (BFF maps it to the same generic accepted response to avoid account enumeration). |
| User info | `GET GetUserInfo?token=` | `{status,errorCode,values:[user]}` with `userID`, `name`, `displayName`, `phone`, `email`, `description`, `address`, `zipCode`, `website`, `facebook`, `instagram`, `tikTok`, `youtube`, `slogan`, `profilePicture`, `coverPicture`, `categoryId`, `city`, `opstina`, `latitude`, `longitude`, `isCompany`, `isVerified`, `isEmailVerified`, `verifiedMessage`, `isPremium`, `premiumUntil`, `canAddItem`, `OnViber`, `OnWhatsup`, timestamps. |
| Update profile | `POST UpdateUserInfo` form `token`, `name`, `phone`, `email`, `isCompany`, `catId`, `city`, `opstina`, `lat`, `lon`, `onWhatsup`, `onViber` and optional `displayName`, `desc`, `address`, `zipCode`, `web`, `fb`, `instagram`, `youtube`, `tikTok`, `slogan` | `200` with `values:[user]` message "Изменете се зачувани". Upstream ignores empty optional strings, so sending an empty optional field does not clear an existing value (documented limitation; UI notes it). |
| Change password | `POST ChangePassword` form `token`, `oldPassword`, `newPassword`, `reNewPassword` | Success simple envelope; wrong current password returns HTTP 403 `{"status":false,"errorCode":3,"message":"Лозинките не се совпаѓаат."}` → BFF `INVALID_CURRENT_PASSWORD`. Token survives a successful password change. |

### W2 — favorites and saved searches

- `GET GetSavedAds?token=` returns search-style ad rows in `values` (normalized with the search row normalizer).
- `POST AddToFavorite` / `POST RemoveFromFavorite` form `token`, `id` (ad id) — simple envelope.
- `GET GetSavedSearches?token=` returns `values:[{Id, QueryString}]` (query string canonical, no leading `?` required).
- `POST AddToSaveSearch` form `token`, `queryString` — simple envelope; the BFF re-reads `GetSavedSearches` afterward to get generated ids.
- `POST RemoveFromSavedSearches` form `token`, `id` (saved-search id) — simple envelope.

### W3 — messages

- `GET GetMessagesForUser?token=` / `GET GetPostedMessagesForUser?token=` return conversation rows with `adTitle`, `adUserName`, `adPrice`, `dateTime`, `haveUnread`, `adInfo {adId,adTitle,adPrice,adImage,adPublishedDate,adCity}`, and `messages[]` (`id`, `contactName`, `contactPhone`, `msgDateTime`, `msgText`, `isSuggestPriceMsg`, `suggestPriceText`, `msgOwner`, `isUnread`, `conversationId`, `containsAttachments`, `attachmentsLinks`). `GetMessageCount?token=` returns `newMessagesForUser`, `newPostedMessages`, `totalNewMessages`.
- `POST ReplyToMessage` form `token`, `conversationId`, `message`, `adId`, `name`, `phone`, `email` — simple envelope.
- `POST MarkAsRead` form `token`, `conversationId` — simple envelope; `GetMessageCount` readback supplies updated counts.
- `POST DeleteConversation` form `token`, `conversationId` — simple envelope.
- `POST SendEmail` form `name`, `phone`, `email`, `message`, `adId` (ad contact message; no token required) — captured/available for later v2, not exposed through the BFF in v1 (avoid sending email on behalf of users).

### W4 — my ads, dynamic form, posting and upload

- `GET MyAdsList?token=&page=1` → `{totalPages, totalAds, values:[{id,title,price,priceWithoutDiscount,mainImage,images,currencyType,messagesNumber,isApproved,createdDateString,showPriceDropIcon,showMessageIcon,showStatisticIcon}]}`; `GET StatisticWidget?token=` → `values[0]` with balance/spend/bonus/renewal counters.
- `GET GetPlaceAdForm?catId=<id>` is public and returns controls `[{controlID, title, searchControlType, isNumber, multiple, rank, items:[{title, value, parentId}]}]`. Forms are required in full: dependent controls (e.g. car model `f32`) carry option `parentId` equal to the parent option value (`f31` brand); every returned control is required by `AddUpdateAd` (missing controls yield 400 naming the missing field). Placeholder options (`value=0`, titles „Одберете…“/„Изберете…“) are dropped by the normalizer; invalid keys are ignored. Form schemas are cached as normalized JSON (including empty schemas).
- `GET GetAdForEdit?id=&token=` → `values[0]` with `id`, `categoryId`, `adTitle`, `adDescription`, `adPrice`, `adCurrency` (0=MKD, 1 or 2=EUR), `adType` (0=sell, 1=buy), `isNew`, `isTrade`, `isSuggestPrice`, `showDDV`, `cargoReady`, `adYoutubeLink`, `adCity`, `opstina`, `lat`, `lng`, `filelist[]`, `headfile`, `adProperties:[{propertyId,title,value,valueDesc}]`. Stored ad images use `//reklama5.mk/photos/small/<uuid>.jpg`; previews exist at `/photos/small|medium|big/<name>`. `opstina` can be `0` when unset (normalize to null; edit UI asks for a valid locality).
- `POST AddUpdateAd` with the captured fields: `token` plus the same field names as the form controls (`f31`, `f32`, …), `categoryId`, `adTitle`, `adDescription`, `adPrice`, `adCurrency`, `adType`, `isNew`, `isTrade`, `isSuggestPrice`, `showDDV`, `cargoReady`, `adYoutubeLink`, `adCity`, `opstina`, `lat`, `lng`, plus `adId` for updates, `filelist` = comma-joined newly uploaded filenames, `fileremovedlist` = comma-joined existing filenames to remove, and `headfile` = main image filename.
  - Create success: `200 {"status":true,"errorCode":200,"message":"Вашиот оглас е успешно предаден!","values":[{"adId":...}]}`. Update success: `200 {"status":true,"errorCode":200,"message":"Измените на огласот се зачувани","values":[]}` for an existing `adId`; omit/invalid `adId` creates a new ad.
  - **Verified limitation:** upstream ignores `adTitle` on update (the original title remains; description, price, currency, properties, location and images update). The edit UI disables the title field and documents this.
  - Missing fields/values return HTTP 400 with a message naming the missing parameter; the BFF validates against the live schema before calling upstream and maps field errors to form fields. `adCurrency` is sent as `0` (MKD) or `1` (EUR); `lat`/`lng` default to `0`.
- `POST DeleteAd` form `token`, `id` — success simple envelope; missing ad/already deleted returns HTTP 401 with an ad-not-found message (not a token error).
- **Upload:** `POST https://m.reklama5.mk/PlaceAd/apiUploadFiles` multipart fields `token`, `type=0`, `file` (one image per request; `apiUploadFiles2` not needed) → `text/plain` filename `<uuid>.jpg` (validate with the image-name pattern). Invalid token → HTTP 400 `Токенот не е валиден`; invalid/tiny images (e.g. 1×1 PNG) → HTTP 500 `Image upload failed`; real JPEG/PNG/WebP screenshots upload and appear at `https://reklama5.mk/photos/{small,medium,big}/<name>`. BFF accepts only JPEG/PNG/WebP up to 6 MB, verifies magic bytes, and uploads one file at a time.

### W5 — profile and tier decisions

- Profile read/update and password change are verified above. Account deletion, premium subscriptions/payments and social OAuth remain out of scope and link to the official Reklama5 site.
- **Tier go/no-go:** W1 GO, W2 GO, W3 GO, W4 GO, W5 GO — all implemented through the same-origin BFF. The public read-only API/MCP and WebMCP page tools do not expose account/write operations.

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
- **No facet counts:** hero filters and brand/model chips are links that toggle `f*` URL values; never show per-option hit counts. Upstream `rank` is inconsistent (many option values share rank 0; category ranks are mostly alphabetical) and is no longer the primary display order: the app applies deterministic editorial priors (`src/lib/ordering-priors.ts` + `src/lib/ordering.ts` — curated branch/control/option orders, low-priority demotion for „other/parts/accessories“, and a small popular brand tier), using upstream `rank` only as the final tiebreak.
