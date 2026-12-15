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
