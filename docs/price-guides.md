# Price guides

Standalone, SEO-friendly price guides for popular car models at `/{locale}/prices` and
`/{locale}/prices/{slug}`. Each guide shows a structured model-level estimate and year-band cohorts
computed from comparable active listings, with sample sizes, truthful active listings and a link to
the exact filtered search.

These are statistical estimates from active classifieds on reklama55 and are **not** an official
valuation. reklama55 is an independent, non-commercial experiment using listing data from Reklama5,
with thanks to the Reklama5 team; it is not affiliated with, sponsored by, or endorsed by Reklama5.
The pages never emit Offer, Product or aggregate valuation markup for the estimates.

## Static registry (`src/lib/price-guides.ts`, client-safe)

- `PRICE_GUIDES` is a curated, static list of `PriceGuideSeed` entries (currently BMW 118, VW Golf,
  Audi A4, Renault Clio, Skoda Octavia, Opel Astra, VW Passat, VW Polo, Skoda Fabia, Toyota Corolla
  and Hyundai Tucson). Brand names, values and category 24 / control
  `f31` / model control `f32` are derived from the live-verified car seeds in `BRAND_HUBS`.
- Model option ids are **never** hardcoded. Each seed lists `modelLabels` aliases (tried in order,
  case/diacritic/punctuation-insensitive); the service resolves the actual upstream model option
  label from the category filter schema, parented to the seed brand value.
- `resolvePriceGuide(slug)` only resolves curated slugs (case-insensitive, trimmed); arbitrary slugs
  return `null`, so unknown paths never trigger upstream work.
- `priceGuideEditorial` supplies model-specific comparison notes, inspection tips and related
  guides in both languages. The guide and index explain sampling and limitations. Listing pages
  link to relevant categories, brands and car guides from existing specs without extra requests.
- `PRICE_GUIDE_YEAR_BANDS` defines at most four bounded static bands (`2021–2026`, `2016–2020`,
  `2011–2015`, `2006–2010`) used with the schema year range control.
- Helpers provide localized paths (`priceGuidePath`, `priceGuideIndexPath`), title/description/
  heading/summary copy (MK/EN), breadcrumb items, JSON-LD builders, and `listPriceGuidePairs()`
  (the `/prices` index pair plus every guide pair) for the static sitemap.
- `findPriceGuideForComparable({ brand, model })` links a reliable ad price-context card to the
  matching guide using folded brand label/value/aliases and model aliases; it returns a seed only
  when both brand and model match confidently and uniquely.

## Service (`src/server/services/price-guides.server.ts`)

`getPriceGuideForSlug(slug)` resolves the static registry first; unknown slugs return
`{ available: false, reason: 'unknown-guide' }` without any cache or upstream call. Known seeds are
wrapped in `cachedJson` with the versioned key `price-guide:v1:<slug>` and a 1 hour TTL
(`PRICE_GUIDE_ENGINE_VERSION = 1`, `PRICE_GUIDE_TTL_SECONDS = 3600`).

The new server function `src/server/price-guide.functions.ts` (`getPriceGuidePageData`) validates
only a bounded slug and delegates to the service; the route loader resolves the static seed and
throws `notFound()` for unknown slugs before calling the server function.

Bounded computation (injectable `search` / `loadSchema` deps for tests):

1. Load `getFilterSchema(24)` (cached 24h). Schema failure returns
   `{ available: false, reason: 'upstream-unavailable' }`.
2. Resolve the brand control/option and alias-matched model option under the brand value. Missing
   controls/options or failed sanitization return `{ available: false, reason: 'model-unavailable' }`
   before any search call.
3. Overall model cohort: `searchAds` with `q: ''`, category 24, all-city, fixed-price-sorted
   (`price_asc`) brand+model filters; page 1 and at most two extra sampled pages (first/middle/last,
   page index capped at 500 via the shared Phase 3 helpers). Collect fixed comparable EUR prices
   (pegged MKD converted; duplicate/invalid/negotiable prices skipped), cap at 60, trim outliers and
   summarize with `summarizePrices`. Fewer than 4 retained samples yields `stats: null` (truthful
   "not enough comparable listings yet" UI); an overall sampling error returns
   `{ available: false, reason: 'upstream-unavailable' }`.
4. Active listings: one newest-sorted page 1 brand+model search, `visibleSearchAds` capped at 6
   promoted/organic deduped items plus the source `total` (`sourceTotal`, always labelled as the
   unverified Reklama5 source total). No per-listing `getAdById` enrichment calls.
5. Year bands: when a schema range control for year exists (`година|year` or property 33), four
   static bands run with bounded concurrency (max 4), each using schema-sanitized brand+model+year
   range filters and the same bounded page sampling. Bands with fewer than 4 retained samples or
   band errors are skipped; missing year control returns no bands.

Total cold work is bounded to 1 cached schema load and at most 16 search calls (3 overall + 1 active
+ 4 bands × up to 3 sampled pages); upstream search pages themselves are cached 90 seconds by the
search service. No full-catalog crawling or per-listing fetches occur.

Returned data is plain and client-safe: `{ available: true, seed, filters, criteria, stats,
yearBands, activeListings, activeListingsUnavailable, sourceTotal, searchState, searchQuery }`, or
`{ available: false, reason }`.

## Routes, UI and SEO

- `src/routes/$locale.prices.tsx` — static `/prices` index (no loader, no upstream calls, no live
  counts). Renders `PriceGuideIndexPage` with grouped static guide cards, vehicle category/search
  links and methodology copy. Index head uses `buildPageHead` with `card: { kind: 'search' }`,
  canonical/hreflang for `/prices`, and `robots: 'index'`. Index JSON-LD is a breadcrumb plus
  `CollectionPage` listing the guide URLs only.
- `src/routes/$locale.prices_.$slug.tsx` — guide page. The underscore keeps `/prices/{slug}` a
  sibling of `/prices` (matching `post_.$adId` / `agent_.$threadId`), so the index route is not a
  layout wrapper. Loader resolves the static seed (404 for unknown) and calls
  `getPriceGuidePageData`. Head uses `buildPageHead` with localized title/description for the
  guide, `path: '/prices/<slug>'`, `card: { kind: 'search' }` (existing card kind only), and
  `robots: 'index'` only when data is available and has overall stats; otherwise
  `'noindex-follow'`. Missing/failed loader data falls back to `buildFallbackPageHead`.
- `src/features/prices/PriceGuidePage.tsx` renders breadcrumbs (home > search > category hub >
  brand hub > guide), the title/intro with caveat, schema criteria chips, overall typical
  low/median/typical high tiles with sample size, year-band table (year range, typical range,
  median, sample; only bands with stats), active listings via `ResultCard` +
  `RowEnrichmentProvider` (capped at 6), a calm empty/unavailable state, disclosure copy and links
  to the exact filtered search (`/{locale}/search?cat=24&f31=...&f32=...`), brand hub and category
  hub. Money values are stored in EUR and formatted through the shared display-currency preference.
- Guide JSON-LD (`priceGuideJsonLd`) emits a breadcrumb plus `CollectionPage`; `mainEntity` is an
  `ItemList` of the visible active listings when present and omitted otherwise. Estimate stats are
  never emitted as Offer/Product/aggregate valuation markup.
- New pages use plain `<a href>` anchors rather than typed `Link` components to the new routes, so
  route-tree regeneration is not required for component tests.
- The sitemap (`src/server/api/sitemap.ts`) appends `listPriceGuidePairs()` statically with
  hreflang alternates; it never calls upstream.

## Entry points

- `PriceContextCard` (`src/components/PriceContextCard.tsx`) shows a secondary localized "See
  prices by year" / "Види цени по години" link to the matching guide when the loaded, reliable
  context's comparable brand/model confidently matches a curated seed.
- The `/prices` index is the browsable directory; footer/sitemap/site discovery can link to it.

## Validation notes

- Registry/JSON-LD/sitemap tests live in `test/price-guides.test.ts`.
- Service bounded-call, alias-resolution, caching-key and unavailable-state tests live in
  `test/price-guides-service.test.ts`.
- UI tests for the index page, guide page and price-context guide link live in
  `test/price-guides-ui.test.tsx` and `test/price-context-ui.test.tsx`.
