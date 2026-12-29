# reklama55 — engineering plan and notes

These notes describe the architecture, design decisions and build plan explored by reklama55, an
independent, non-commercial experiment using listing data from Reklama5. With thanks to the
Reklama5 team; reklama55 is not affiliated with, sponsored by, or endorsed by Reklama5. See
[`NOTICE.md`](../NOTICE.md).

Product positioning and scope live in `docs/spec.md`; Reklama5 integration notes in
`docs/upstream-api.md`; design in `docs/design.md`; tooling rules in `docs/skills.md`; API/MCP
reference in `docs/api.md`; security posture in `docs/security.md`; agent tool strategy in
`docs/agent-tools.md`.

## 0. Ground rules

- **Stack:** Bun, React 19, TanStack Start/Router/Query on Cloudflare Workers, Zod 4, Hono (for
  `/api/*`), Tailwind v4, Oxlint + Oxfmt, tsrs (with official TypeScript parity check).
- **Rendering:** hybrid TanStack Start — SSR for public pages, client-only saved/account views,
  SPA-like navigation.
- **Reklama5 transport:** all calls go through `src/server/upstream/client.server.ts`. Local dev
  uses `UPSTREAM_TRANSPORT=direct` in an ignored `.dev.vars`. Deployments can use
  `UPSTREAM_TRANSPORT=proxy` with the `REKLAMA5_PROXY` container binding (allowlisted Python
  HTTP/1.1 proxy in a Durable Object-owned `lite` Cloudflare Container). Both transports enforce
  the same allowlist and bounds.
- **Bounded scheduled work:** only opt-in public listing and saved-search checks, notification
  delivery and cleanup. No catalog crawling, historical price tracking or Web Push.
- **No Playwright/E2E/visual snapshots:** `bun test` + React Testing Library + `happy-dom`, happy
  paths and regressions only.
- **Accounts and writes are optional features** through the same-origin account server BFF at
  `/api/v1/account/*`; never invent a local credential store. Public API/MCP/WebMCP remain read-only
  with no account/write tools. Account deletion, premium features and payments stay on the official
  Reklama5 site.
- **No full-catalog crawl/index.** Every feature works from live Reklama5 search/detail endpoints
  plus bounded caching.
- **Agent tooling follows `.agents/skills/build-webmcp-tools`:** `document.modelContext`, React
  via `useWebMCP` from `use-webmcp-tool`, annotation/output budgets, structured tool errors, UI
  sync. Design goals/role-plays before schemas and code.
- **Done means:** `bun run check`, relevant `bun test`, `bun run build` pass; live happy path
  checked; mobile ≈375px and desktop ≈1440px usable; no secrets in client/logs; docs updated.
- **Public repository hygiene:** no personal deployment URLs, account/resource ids, real secrets,
  private session material or local paths; deployment values use placeholders/environment
  variables. Docs and user-facing copy keep the experiment/non-commercial/thanks positioning and
  respectful neutral wording.

Current state: the experiment implements the home/search/ad-detail foundation, schema-driven
filters and row view, local-first saved/collections/compare + PWA offline support, WebMCP tools +
`/agent`, public read-only `/api/v1`, OpenAPI, `/llms.txt`, read-only `/mcp`, SEO/JSON-LD,
optional accounts/writes + account UI + posting wizard, visual enrichment/discovery and hardening.
WebMCP evaluation cases are included but not run in CI. Remaining work is open-ended exploration
and maintenance rather than a launch schedule.

---

## 1. Full category filtering system

### 1.1 Observed integration behaviour

- `GetCategories` returned a flat list of 1,440 categories across **4 levels** (26 level-1,
  356 level-2, 863 level-3, 195 level-4 in the observed snapshot). Each row has `id`, `parentId`,
  `title`, `rank`, `hasChilds`, `level`; `id=0` is "All categories". Build the tree by `parentId`,
  never by title.
- `GetSearchProperties?catId={id}` returns `[]` for many categories. Filter-rich categories
  include cars (24), houses/villas (158), apartments (159), phones (559), desktop computers (581).
- Parent categories often have **no schema even when children do**: `catId=157` (Real estate)
  returns 0 controls while children 158/159 return 9/10. `catId=1` (Motor vehicles) returns 0 while
  child 24 returns 14.
- Child property keys can be accepted on a parent category by the API, but combining keys from
  different child schemas gives overlapping/unexpected counts. Do not build composite parent
  schemas from child controls; offer child drill-down instead.
- Every sampled control has `searchControlType=1` and behaves as a select; ranges are pairs
  `f<id>_from` / `f<id>_to` with preset numeric options. The normalizer still tolerates other
  types by falling back to a numeric/text or generic select control.
- **Dependent options:** car models (`f32`, 2,514 items) carry `parentId` equal to the brand option
  value (`f31`, 70 items). The API accepts a model without a brand, but the UI should require a
  brand first and reset the model when the brand changes. Build the dependency from option
  `parentId` values, not hardcoded car logic.
- **Arbitrary range values are accepted** by the API even when not in the preset list. UI can use
  preset chips plus numeric inputs.
- There are **no facet counts** in the API. Never invent hit counts per option; only show the total
  from the search response.
- Multi-value filters degrade safely to single-select because repeated/comma-separated values are
  not honored reliably.

### 1.2 Domain model and normalizer

Server module `src/server/services/filters.server.ts` + shared types in `src/lib/filters.ts`:

```ts
type FilterControl =
  | {
      kind: 'select'
      key: string                 // e.g. 'f31'
      propertyId: number
      label: string               // source label, with optional EN overlay
      multiple: boolean
      options: { value: string; label: string; parentValue?: string }[]
      dependsOn?: string          // control key whose selected value must equal option.parentValue
      display: 'chips' | 'select' | 'combobox'
      group: 'primary' | 'more'
    }
  | {
      kind: 'range'
      fromKey: string             // e.g. 'f33_from'
      toKey: string               // e.g. 'f33_to'
      propertyId: number
      label: string
      unit?: string               // derived from label/value titles when obvious (m², km, kW, €)
      presets: { label: string; value: number }[]
      group: 'primary' | 'more'
    }
  | { kind: 'unknown'; key: string; label: string }

interface FilterSchema {
  categoryId: number
  controls: FilterControl[]
}
```

Normalization rules:

1. Fetch by active category ID; cache positive **and empty** schemas (`filters:v3:cat:<id>`, 24h
   edge cache). Lazy fetch only for the active category; never prefetch all categories.
2. Drop placeholder items (value `0`, titles starting „Одберете…“ / „Изберете…“).
3. Pair `f<id>_from` and `f<id>_to` controls when both exist (same property/base ID): one range
   control; strip „Од/До“ from the shared label; derive unit from parentheses or option titles when
   present; sort numeric presets ascending.
4. Detect dependencies: if an option has a non-zero `parentValue` (from raw `parentId`) that appears
   in exactly one other control's option values, set `dependsOn` to that control key. Multiple
   valid parents → leave independent. Options with no parent apply to all parent values; filter the
   UI list by the selected parent.
5. Display heuristic: ≤12 options → `chips`; 13+ → searchable `combobox`; dependent model controls
   always use a searchable combobox with virtualization/limit.
6. Ordering & grouping: `src/lib/ordering.ts` + `src/lib/ordering-priors.ts` apply static editorial
   priors (curated top-level category order, curated level-2 family order per main branch,
   low-priority „останато/делови/опрема/other/parts/accessories“ demotion for long-tail
   siblings/options). Curated per-category filter-control priority (`FILTER_PRIORITY`) sets both
   control order and the „primary“ set; uncurated schemas keep the fallback heuristic (first 5
   standalone non-dependent controls + ranges primary). Closed option sets sort in fixed logical
   order; brand/manufacturer controls use a small editorial popular tier then alphabetical; other
   lists keep source order with „other/not important“ last. Source `rank` is only the final
   deterministic tiebreak, never shown as counts. Every control stays visible in the expanded
   panel — grouping never hides filters completely. Brand-like controls form an identity tier
   rendered above the common fields: a brand with one dependent model composes into a single
   searchable brand+model combobox (`BrandModelField`); standalone brand/manufacturer controls
   lift there too, followed by keyword, location and price.
7. i18n overlay `src/lib/taxonomy-i18n.en.ts`: translate common control and option labels by source
   title for EN; untranslated labels fall back to Macedonian with `lang="mk"`. Never
   machine-translate at request time.
8. If schema fetch/normalization fails, propagate a safe error for API/search states; common
   filters still work. Do not render invented filter options.

### 1.3 Category cascade (levels 1–4)

The category hierarchy is the primary "sub-sub-category" mechanism.

- **Category picker:** branching tree popover on desktop and inline section in the mobile sheet,
  keeping the rich `CategoryVisualTile` visuals. Opens at the active category's branch with a
  clickable breadcrumb and current-level rows; tapping a branch drills into its children (first
  row „Сите/All“ selects the branch itself), leaves select immediately. Typing switches to flat
  search results; clearing returns to the current branch tree. Selecting any level applies that
  category; the current category path stays visible in breadcrumbs and as an active chip.
- **Drill-down chips:** when the active category has children, show its immediate children as
  horizontally wrapping chips below the heading/filter top („Подкатегории“ / „Narrow category“),
  each a link applying that child with property filters cleared. This lets users walk 4 levels
  without a giant dropdown.
- **Parent with empty schema / children with schemas:** show children chips + short hint „Избери
  подкатегорија за повеќе филтри“ („Choose a subcategory for more filters“). Once a child such as
  „Станови“ is selected, its schema loads and filters appear.
- **All categories (`cat` absent):** show only common filters (keyword, category picker, city,
  price) plus a prompt to choose a category to unlock specific filters. No property filters until a
  category is active.
- **Changing category:** apply immediately (URL + loader), reset every `f*` key, keep `q`, `city`,
  `priceFrom`, `priceTo`, `sort`, `view`. Never send stale child filters to a new category.

### 1.4 Filters UI/UX

**Desktop (≥lg):** sticky left rail (`~290px`):

1. Category block: branching category picker trigger.
2. Identity control for brand-like schemas (brand + dependent model as one smart combobox;
   standalone brand select), then core filters: keyword, city, price range (€), sort in results
   header.
3. Dynamic controls for active category (remaining primary first), „Уште филтри“ disclosure for
   the rest.
4. Draft state: users can change several controls before applying; „Прикажи резултати“ applies.
   Category drill-down applies immediately. „Исчисти“ resets filters via link. Active applied
   filters are chips above results with one-click removal.
5. Each selected control shows its value; dependent controls are disabled with hint „Прво избери
   марка“ until parent selected, and clear when parent changes.

**Mobile (<lg):** no persistent sidebar. Sticky row above results with `Филтри (N)` button +
category chips horizontal scroll. Button opens a full-height bottom sheet:

- Draft state with sticky footer: „Прикажи резултати“ (primary) and „Исчисти“.
- Sections: category cascade, core filters, primary dynamic controls, collapsible more filters,
  dependent comboboxes inside the sheet.
- Category change inside the sheet resets draft property filters and loads the new schema (skeleton
  while loading).
- Close without applying discards draft; URL is unchanged.

**Controls:**

- Single select ≤12 options → chips; selected state uses ink/cobalt, not color alone.
- Multi-select → checkbox/toggle chips; degrade safely to single-select when the source ignores
  repeated/comma values (current behavior).
- Combobox → searchable list, keyboard navigation, clear button, empty search message; handles
  thousands of models without rendering all nodes (cap visible results ~80 + search).
- Range → from/to numeric inputs (`inputMode="numeric"`, `min=0`) + preset chips; swap if
  from > to; empty = unbounded; show unit suffix.
- Price common filter stays custom (two numeric inputs in €, no preset restrictions).
- „No category-specific filters“ state shows a compact hint under core filters; no empty checkbox
  groups.

**URL state:** extend `SearchUrlState` with `view?: 'rows' | 'grid'` and dynamic property filters
`f<id>[_from|_to]` (validated key pattern and numeric value pattern; unknown keys dropped).
Canonical URL keeps base keys + sorted `f*` keys; pagination/sort/view/category links preserve
valid filters. Server parser extracts base state + `filters` map and re-validates filters against
the active category's schema before calling the source API (drop invalid keys/dependent values).
Smart-query parsing still applies after validation.

**New server functions/services:**

- `getFilterSchema(catId)` (cached, normalizer; used by search loader and client category change).
- `getSearchPageData` additionally returns `filterSchema` + child categories for active category
  (or client derives children from taxonomy already returned).
- `searchAds(params)` unchanged seam; receives sanitized `filters`.

### 1.5 Filter acceptance criteria

- Cars: brand → model dependent combobox works; changing brand clears model; brand+model+fuel+
  transmission+year/mileage ranges produce API results.
- Real estate: selecting level-1 „Недвижности“ shows child chips and core filters only; choosing
  „Станови“ loads apartment controls; choosing „Куќи / Вили“ loads its different schema; no stale
  apartment filters in URL or request.
- Level-4 category (e.g. tyres: Motor vehicles → Auto parts → Tyres & rims → Tyres) is reachable
  via cascade and searchable picker; breadcrumb shows full path.
- Category with zero schema (e.g. Jobs) shows core filters + hint, no broken empty panel.
- Mobile sheet draft/apply/reset and desktop draft/apply both produce canonical URLs; reload
  reproduces exact filters; back button restores previous filter state.
- EN UI shows translated common labels; unknown labels fall back to MK without layout break.

---

## 2. Listing rows (default view), rich specs and galleries

### 2.1 View modes

- `view=rows` is the **default** results layout. `view=grid` is optional via a segmented icon
  toggle in the results header; persisted in URL (`view=grid` only; rows = absent) and remembered
  in localStorage for next visits when URL does not specify. Links preserve `view`.
- Rows list is single-column; grid mode uses `AdCard` (2–3 columns) with the same save/compare
  actions.
- No infinite scroll. Clean searches also support crawlable SSR pages 2–4, using bounded cursor replay. For interactive search: use a criteria-bound cursor stream with an accessible Load more button (up to 45 visible items per web batch; cursor kept in client state, not the URL). Criteria (q/cat/city/price bounds/sort/property filters) are canonicalized and bound into opaque versioned cursors with visible vs hidden-run modes, source page 1–500 and raw source item offset; bounded scans fetch at most 5 source pages per request and never crawl the catalog. When a price range or `price_asc` sort is active, listings with unusable/non-fixed prices are omitted from eligible results and exposed only as collapsed inline hidden-segment dividers („N огласи со невалидна цена“ / “N listings with invalid price”) that expand lazily in place; fixed prices simply outside the range are skipped silently. REST/MCP/AI/WebMCP share the stream and never include hidden items as matches.

### 2.2 Row anatomy

**Desktop row (≥md):** card with 3 zones:

1. **Gallery left (~300–320px, 4:3):** primary image with low-res → full-res upgrade, image count
   badge, prev/next arrows, low-res thumbnail strip, click/„Види сите N слики“ opens lightbox.
   Promoted stamp overlays top-left.
2. **Body center (flex-1, min-w-0):** category + posted age eyebrow; title (2-line clamp, link to
   ad); identity line + visual spec tiles + „+N“ passport; description excerpt (2 lines, muted,
   after enrichment); footer meta: location, seller type/company/verified.
3. **Price/actions right (~170px):** price tag (discount previous price struck-through), save
   button, compare button, „Види детали“ link/button; source link stays on ad page.

**Mobile row (<md):** stacked card, full-bleed gallery pager top (4:3, swipeable, dots/count),
then padding: badges + age, title, price + save/compare row, identity line, spec tiles horizontal
scroll/wrap, 2-line description excerpt, location/seller footer. Tap image opens lightbox; tap
title/body opens ad; interactive controls never nested inside the title link.

**States:** promoted rows clearly labeled and separated in the promoted section; organic rows
below. Loading skeleton for enrichment uses reserved lines to avoid layout shift. Missing image
uses patterned placeholder. Missing description hides excerpt block.

### 2.3 Row gallery: low-res first, lazy full-res

Data from search rows includes an `images[]` list (big URLs). Extend normalized `AdSummary` with
`images: AdImageSet[]` limited to the first 12 images: `{ small, big }` pairs derived by swapping
`/photos/(big|medium|small)/` (the `medium` preview is derived on demand); validate hosts via
`sanitizeImageUrl`. Observed upstream sizes are `small` 100×75, `medium` 200×150 and `big` 640×480
(portrait files are narrower: 56×75, 112×150, 360×480); srcset descriptors must use those real
widths.

Behaviour:

1. Render the fast `medium` preview immediately with explicit aspect ratio, `loading="lazy"` for
   offscreen rows (first rows eager), `decoding="async"`, aspect wrapper → zero CLS.
2. When a row approaches the viewport (IntersectionObserver, `rootMargin: 300px`), lazily preload
   the full-res (`big`) primary image with low fetch priority; upgrade the displayed image with a
   short opacity fade, keeping low-res as fallback. Never block rendering on full-res; cancel on
   unmount.
3. Other slides show low-res previews initially. When the user navigates the carousel, keep the
   outgoing slide visible underneath while the incoming slide fades/slides in with a minimal
   directional transition (respecting reduced motion); preload adjacent `medium` previews so the
   next/prev click never flashes a loading placeholder. Detail galleries and the lightbox also
   preload adjacent `big` slides; rows/cards upgrade the active slide on demand. Visual images use
   empty `alt` text (preventing browser loading-placeholder text flashes) while the wrapper exposes
   the accessible image name.
4. **Row carousel:** arrows, keyboard Left/Right when gallery focused, clickable thumbnails; index
   state resets per ad; `aria-label` per control; image alt: title + position.
5. **Lightbox/dialog:** full-screen (mobile) or large modal (desktop) with all images, next/prev,
   keyboard arrows/Esc, thumbnail strip, counter, focus trap and restore focus, body scroll lock.
   Use an accessible dialog primitive matching the design tokens. Lazy-load big slides on open and
   preload adjacent slides; share the decoded-image cache with the carousel during the session.
6. Row thumbnail strip uses `small`, not big; `big` is never rendered for every thumbnail at once.
7. If `images[]` has one image: no arrows, badge optional. Zero images: placeholder, no lightbox.
8. Save-data hint: when `navigator.connection?.saveData` is true, skip automatic full-res upgrade
   for non-visible rows and only load big on explicit open.

### 2.4 Rich specs UI

Two layers of data:

- **Immediate (from search row `subTitle`)**: split specs, each classified into semantic tokens
  (`year`, `mileage`, `power`, `area`, `rooms`, etc.) when patterns match.
- **Enriched (from ad detail `adProperties`)**: full property list with `propertyId`, label, value,
  valueDesc.

Presentation model: semantic descriptor + value portrait in `src/lib/spec-presentation.ts` and
`src/lib/spec-visuals.ts` (brand/model/property/land identity extraction, truthful parsers for
floors, rooms/seats/bath tallies, storage/inches frames, condition/land/home glyphs, material
swatches). `SpecTiles`/`SpecGrid` and `ComparePage` render the same visual system; unrecognized
values stay honest text tiles rather than fabricated gauges.

- Car rows: identity line (brand/model) + year, mileage, power, fuel/transmission visual tiles.
- Real estate: property type, area, rooms, floor/heating/condition cues with units.
- Generic categories: first meaningful specs as label/value or value with unit; extra specs behind
  a `+N` visual passport.
- Colors render a small swatch dot when the value matches a known color word; boolean values
  render check/cross text („Да/Не“, „Yes/No“); unknown values render plain text. Never show raw HTML.
- **Row:** visual tiles wrap on desktop; horizontal scroll with fade on mobile if needed; „+N“
  opens an accessible popover/sheet listing all specs. While enrichment is loading, render
  immediate specs from `subTitle`; when enriched specs arrive, replace/extend without shifting
  layout dramatically.
- **Ad detail page:** rich spec grid with icon tile + label + value; keep all properties visible.
- **Translation overlay:** property labels/value descriptors in MK/EN; fallback to source with
  `lang="mk"`.

### 2.5 Description excerpt + row enrichment pipeline

Search responses do not return descriptions or full `adProperties`. Implementation:

1. **Server service** `getAdEnrichment(ids: number[])` in `src/server/services/ads.server.ts`:
   validate ids (integer, dedupe, cap 8 for a batch); reuse cached ad-detail service (TTL ~10 min);
   concurrency limit 4 per batch; tolerate partial failure; excerpt = sanitized plain text,
   collapsed whitespace, trimmed around ~220 chars on word boundary + ellipsis.
2. **SSR first paint = summaries only:** `SSR_ENRICHMENT_COUNT = 0`; page loaders render summary
   rows (promoted + organic) with no blocking ad-detail calls. Page/SSR payloads drop the
   duplicated flat `items` copy (`SearchPageResult` carries `promoted` + `organic` once); category
   and brand hub loaders stay lean and the ad page shell loads its detail/taxonomy with similar ads
   as a separate query. The full search loader keeps `SearchResult.items` for the global WebMCP
   `search_ads` tool.
3. **Client lazy enrichment:** visibility-driven provider watches cards without enrichment; when
   near viewport, collect a bounded batch of IDs and call the server function, merge into Query
   cache keyed by ad ID. Deduplicate in-flight IDs; do not refetch already enriched IDs when
   navigating back (staleTime ~5 min). On error, keep summary state without error spam.
4. **No-JS:** pages render summary specs from `subTitle` only; description excerpts and full specs
   appear after client hydration/enrichment.
5. **Source load:** bounded detail calls on scroll only; cached; cap concurrency and timeout;
   failures degrade silently to summary rows.

### 2.6 Performance and accessibility

- `content-visibility: auto` + `contain-intrinsic-size` on rows; avoid layout thrash from images
  via aspect-ratio wrappers.
- Images: list rows/cards paint the fast `medium` preview immediately and progressively crossfade in
  `big` (the largest upstream variant) once near the viewport and loaded, with low fetch priority for
  upgrades, no `big` images in DOM before upgrade and Save-Data skipping upgrades; adjacent previews
  are preloaded and prev/next keeps the outgoing slide under a short reduced-motion-aware
  fade/slide, with detail/lightbox additionally preloading adjacent `big` slides; compact thumbnails
  and legacy fallbacks use responsive `srcset` with measured widths via `imageSrcSet`; gallery
  thumbnail strips defer `small`/`medium` sources until near the viewport; accessible image names
  live on wrappers (visual `<img>` uses empty `alt`); lightbox focus trap/restore; 44px hit targets.
- Deferred work and payloads: `PriceContextCard` fetches only near the viewport (300px margin, plus
  an explicit show-estimate fallback); similar ads load separately from the ad shell; hub/search
  page loaders skip SSR row enrichment and duplicated `items`; heavy routes (`search`, `ad`,
  category/brand hubs) set `preload: false` while intent preloads keep a 30 s stale time; the global
  WebMCP tool bundle is lazy-loaded only after feature detection succeeds; preload only the Onest
  and Unbounded Cyrillic+Latin variable font subsets.
- Local-store subscriptions are narrowed (`useIsAdSaved`, `useIsAdInCompare`, `useCompareEntries`,
  `useLocalDisplayCurrency`, `useLocalPersistenceStatus`) and spec rendering is memoized so
  unrelated store updates do not rerender list items.
- Keyboard: row title link, gallery arrows, save/compare buttons reachable in logical order; no
  focusable nested inside links; active filters and sheet controls labelled.
- Row data payload: limit image sets to first 12 as `small` + `big` pairs to limit dehydration.
- RTL tests (minimal): row gallery next-image + preview→full-res upgrade path and viewport deferral
  (mock Image/IntersectionObserver), lightbox open/close, spec pill fallback, description excerpt
  truncation, scroll enrichment happy path, measured responsive image srcsets, deferred
  thumbnails/price-context, route preload policy and narrow store subscriptions.
  Filter tests: schema normalization (range pairing, dependency, placeholder removal), URL
  sanitize, brand→model reset, apply/reset happy path.

---

## 3. Supporting workstreams

### 3.1 Saved, compare, collections + PWA/offline

- IndexedDB store (`src/lib/local-store.ts`, localStorage fallback) for `savedAds` (snapshot of
  AdSummary + detail when available), `collections` (named lists with notes), `savedSearches`
  (canonical `SearchUrlState` + label), `compare` (ordered ids, max 4), `drafts`,
  `recentSearches`, `recentlyViewed`, `displayCurrency`. `STORAGE_VERSION = 3`: payloads carry a
  `__localStore` envelope (`at`, per-tab `writer`, per-key revision stamps plus bounded tombstones
  pruned after 30 days); legacy v3 payloads without the envelope stay readable with initial stamps.
- Store hydration client-only; SSR renders guest/skeleton states without hydration mismatch.
  Initialization picks the newest durable candidate by stored timestamp (IndexedDB wins ties),
  repairs the other backend, and merges cross-tab changes per key/scalar with stamp comparison
  (not whole-blob last-write-wins); pending markers, tombstones and queued local mutations survive
  stale remote broadcasts. Cross-tab sync via `BroadcastChannel`/storage events.
- Writes are queued and expose persistence status (`idle`/`saving`/`saved`/`error`, pending flag,
  backend, revision); `flushLocalStoreWrites()` waits for pending writes. On quota failure
  ephemeral history (`recentlyViewed`/`recentSearches`/`compare`) is pruned and retried while saved
  items stay intact; durable write failures show a global localized `LocalStoreNotice` with retry
  (`retryLocalStorePersistence`) instead of silently losing changes, and save/draft status waits
  for persistence success.
- Actions on rows, ad page, search: Save, Compare. Compare tray and `/compare?ids=…` table with
  sticky first column, shared/differing spec highlighting, remove, add-more link. Collections UI
  on `/{locale}/saved` tabs: Ads / Searches / Collections; create/rename/delete collection, add
  note per saved ad, export/import JSON, clear all.
- Saved searches reopen canonical URLs. Signed-in users can separately opt into alerts.
- PWA: manifest (`name`, icons 192/512/maskable, theme/background colors, standalone, start_url
  `/{locale}`), service worker (`public/sw.template.js` built by `scripts/build-sw.mjs`, which
  injects critical precache URLs, optional icon/manifest/favicon URLs and a content-hash
  `BUILD_REVISION`). Caches are revisioned
  `reklama55-{shell,assets,pages,visuals}-v3-<revision>`; activate purges only other `reklama55-*`
  caches. Critical entry/CSS/offline precache failures fail install; optional icon/manifest/favicon
  failures are tolerated. Never caches `/api/*`, `/_serverFn*`, `/cdn-cgi/*`, `/__*` or
  cross-origin responses; dynamic routes are network-only and only allowlisted queryless route
  shells (`/{locale}`, `/{locale}/saved`, `/{locale}/compare`) are stored as 200 HTML in `pages`
  with best-effort install shells in `shell`. Navigations time out after 4 s and fall back to the
  route shell, locale shell, or cached `offline.html`. `/illustrations/` and `/logos/` are not
  precached; they use a runtime `visuals` cache capped at 160 entries. The SW never calls
  `skipWaiting()` automatically: `PwaControls` offers an update prompt, and only a user-confirmed
  refresh flushes local-store writes, posts `SKIP_WAITING`, and reloads once on `controllerchange`
  (another tab's activation only offers refresh; active work is never force-reloaded). Offline
  banner and offline saved view remain.
- Tests: RTL for save/unsave, compare count/limit, collection add/note, IDB wrapper happy path,
  persistence failure/quota/merge regressions, and PWA manifest/SW lifecycle/update regressions;
  no E2E.

### 3.2 Agent layer (WebMCP + agent surfaces)

Per `docs/skills.md` and `build-webmcp-tools`; design tools before code.

- **Shared tool registry:** `defineTool` (`src/lib/agent/define-tool.ts`) turns Zod input/output
  schemas into clean JSON Schema objects; descriptions „what + when“; compact serializers keeping
  outputs ≤1,500 chars; errors resolved as `{ error, code, retryable }`; stable tool names ≤30
  chars; parameter descriptions ≤150 chars.
- **WebMCP React integration:** `useWebMCP` from `use-webmcp-tool`; feature-detect
  `document.modelContext`; call `waitForToolsUntil` where registration depends on route data;
  unregister on route leave via AbortSignal; no `navigator.modelContext` dependency. `/agent`
  displays live support status, registered tools, schemas, test runner calling real
  `document.modelContext.getTools()` / `executeTool()`, example prompts, links to OpenAPI/MCP.
- **Page-scoped tools:** global `search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads`; search
  `get_filter_options`; ad `get_current_ad`, `reveal_seller_contact`; saved `list_saved_ads`,
  `run_saved_search`. See `docs/agent-tools.md` for final inventory.
- **Annotations:** omit false values; `readOnlyHint` only on pure queries; navigation/state
  changes omit `readOnlyHint`; `untrustedContentHint: true` on any tool output with third-party
  text; no direct irreversible actions.
- **Public API/agent surfaces:** Hono mounted in custom server entry for `/api/v1/*` (meta,
  taxonomy, search, filters, ads, similar, price context, row enrichments), OpenAPI 3.1 at
  `/api/openapi.json`, `/llms.txt`, read-only `/mcp`, JSON-LD, sitemap for taxonomy/brand hubs,
  canonical/hreflang.
- **AI chat hardening:** `POST /api/agent/chat` enforces a 96,000 UTF-8 byte request budget
  (checked by chars and UTF-8 bytes; client history trims oldest whole turns; the UI maps
  413/conversation-too-long to a localized "start a new chat" message), caps automatic client
  continuations at 6, dedupes repeated per-turn client tool calls in a 64-entry result cache,
  sanitizes/JSON-encodes keyword context in the system prompt, redacts emails, URLs, bare domains,
  labeled/bare social handles and phone numbers from tool text and labels, and caps server chat
  tool outputs at 4,000 characters. WebMCP `get_filter_options` surfaces
  `FILTER_PAGE_OUT_OF_RANGE` for out-of-range option pages.
- **Tests:** unit/RTL tests with a fake `document.modelContext`; no browser E2E dependency.

### 3.3 Accounts, sync and writes

**Server BFF (implemented):** server-only integration in
`src/server/services/account.server.ts`; no passwords stored; D1 `sessions`
(`migrations/0001_account_sessions.sql`, hashed session id, AES-GCM encrypted upstream token via
`SESSION_ENCRYPTION_KEY` or a domain-separated `UPSTREAM_PROXY_TOKEN` derivation, user id, expiry
with sliding renewal plus a 30-day absolute cap from `created_at` and refreshed renewal cookie);
`__Host-r5_session` Path=/ HttpOnly Secure SameSite=Lax cookie; same-origin + `x-r5-csrf: 1`
mutation checks; `AUTH_RATE_LIMITER` scopes (`login`, `register`, `password`, `upload`, `draft`, `write`, fail-closed
on binding errors); streaming bounded bodies (JSON ≤32 KB, multipart upload requests ≤7 MB,
magic-byte image checks ≤6 MB); password change deletes other sessions for the same user; generic
errors; no tokens/passwords in logs or HTML; `Cache-Control: no-store`; upstream 401 clears the
session row and cookie. Account routes are excluded from wildcard CORS and the public API bucket and
are not in OpenAPI/MCP.

**Tiers:**

- W1 identity: login, register, forgot password, logout, me, resend verification if supported.
- W2 favorites + saved searches: account source of truth; first-link merge of local guest items;
  optimistic write-through UI with rollback; automatic background resync on page open/route
  changes, focus/visibility, reconnect and 5-minute visible polling; pending local additions
  preserved without resurrecting remote deletions; ownership teardown on explicit guest state,
  session expiry, logout or account switch with generation/ownership guards rejecting stale
  in-flight results; SavedPage surfaces idle/syncing/synced/error status and retry. Saved page
  switches seamlessly.
- W3 messaging: inbox, unread count, conversation, reply, mark read, delete; no realtime socket
  (refetch on focus/manual).
- W4 my ads: list, status, statistics if returned, dynamic edit form from
  `GetPlaceAdForm?catId`, create/edit via `AddUpdateAd`, photo upload (multipart request ≤7 MB,
  JPEG/PNG/WebP image ≤6 MB magic-byte checks), draft autosave locally,
  preview + explicit publish confirmation, delete with confirm; double-submit guard.
- W5 profile basics + password change. Account deletion/premium payments link to official
  Reklama5 pages.
- Out of scope: social OAuth login, in-app payments/premium purchase, message and expiry alerts,
  in-app account deletion.

**Proxy support (implemented):** container proxy + DO/client accept only `GET`/`POST` to
`https://reklama5.mk/apiWeb/...` plus `POST` only to the exact
`https://m.reklama5.mk/PlaceAd/apiUploadFiles` URL (no query), body cap 10 MB, response cap 6 MB,
20 s timeout, no redirects; shared token compared in constant time; never pass upstream tokens
through logs. Direct mode enforces the same URL/method allowlist. **Integration limitations:**
updating an ad keeps the original title on Reklama5 (edit UI locks the title); sending empty
optional profile fields does not clear existing values; forgot-password emails a newly generated
password (not a link); tiny/invalid images are rejected by upstream upload.

### 3.4 Hardening

- Accessibility pass (keyboard, focus, labels, live regions, contrast, reduced motion, 320px no
  overflow); run `web-design-guidelines` checklist on UI files.
- Performance budgets: p75 mobile LCP <2.5s, INP <200ms, CLS <0.1; initial route JS target ≤200KB
  gzip; font subsets (Onest/Unbounded Cyrillic+Latin only, preloaded); responsive `srcset` images +
  lazy upgrade; viewport-gated price context; delayed gallery thumbnails; lazy global WebMCP bundle;
  route preload tuning (`defaultPreloadStaleTime` 30 s; search/ad/hub routes `preload: false`);
  summaries-only SSR without blocking enrichments and lean page payloads (`SearchPageResult` timeline with `nextCursor`/source `total`/`windowCapped`, no duplicated `items`); narrow local-store subscriptions; cache TTLs reviewed.
- Security: CSP, HSTS, frame/referrer/permissions headers; sanitize listing content at boundary;
  allowlist image hosts; rate limits on API/MCP/auth; proxy allowlist reviewed; no secrets in
  repo/logs (`.dev.vars` ignored; config placeholders only); client bundle secret scan
  (`check:client-secrets`) and post-deploy smoke gate (`smoke:deploy`).
- Observability: request-scoped logs use a single Worker-generated request id per request
  (internal `x-r5-request-id` header + `AsyncLocalStorage`; client-supplied ids stripped/ignored;
  response `X-Request-Id` set server-side; Worker entry, REST API errors, account BFF, rate
  limiters, upstream client and agent chat include it); safe error classification
  (`errorName`/`errorCode`) on monitor/agent failure logs; Workers Logs/Traces enabled; error
  reporting for server fn failures; event logging for proxy errors.
- CI/CD: `verify` runs `bun run check`, `bun run typecheck:official`, `bun test` (including release
  script tests and Python proxy allowlist tests), `bun run build` and `bun run check:client-secrets`;
  deploy validates `SITE_URL`, builds/scans, injects the D1 id, applies D1 migrations, deploys and
  runs the bounded post-deploy `smoke:deploy` checks.
- i18n/SEO: metadata, canonical, hreflang mk/en, Open Graph, sitemap, category hub pages.
- Contract smoke checks with fixtures + live checks; graceful 503 state when Reklama5 is
  unavailable.
- Docs: plan, spec, integration notes, README, AGENTS, NOTICE/THIRD_PARTY_NOTICES.

---

## 4. Implementation checklist

### Milestone A — Filters + row view (implemented)

- [x] **A1 Domain + schema:** `AdSummary` image sets (small/big, max 12); filter domain types;
  `SearchUrlState` (`view`, dynamic `f*` keys) parse/serialize/sanitize; URL round-trip tests.
- [x] **A2 Filter service:** `filters.server.ts` fetch/cache/normalize; pair ranges, strip
  placeholders, detect dependencies, grouping, EN overlay lookup, empty-schema caching, safe
  failure; normalization tests.
- [x] **A3 Category cascade data:** tree helpers (children, breadcrumb, level path, searchable flat
  index with parent names) + `getFilterSchema` server fn.
- [x] **A4 Filter UI desktop:** category picker + drill-down chips; draft state; chips/combobox/
  dependent combobox/ranges; primary vs more grouping; Apply/Reset; active filter chips; URL writes.
- [x] **A5 Filter UI mobile:** bottom sheet with draft/apply/reset, category cascade, scroll inside
  sheet, focus trap, body scroll lock, schema-loading state.
- [x] **A6 Search loader updates:** load schema for active category; validate/sanitize filters;
  keep explicit structured filter state; no stale filters across category change.
- [x] **A7 Gallery primitives:** progressive `RowGallery`, thumbnail strip, lightbox dialog with
  keyboard/focus restore/lazy big slides; RTL tests.
- [x] **A8 Rich spec presentation:** visual spec tiles/identity lines and reusable spec grid on ad
  detail; fallback for unknown specs; RTL tests.
- [x] **A9 Row enrichment service + server fn:** `getRowEnrichments` (≤8 IDs, concurrency 4,
  excerpt ~220 chars, detail cache, partial failures); SSR renders summaries only
  (`SSR_ENRICHMENT_COUNT = 0`), client lazy enrichment, page payload drops flat `items`; unit
  tests.
- [x] **A10 ListingRow + view toggle:** desktop/mobile rows; description excerpt + lazy
  enrichment via visibility/IntersectionObserver + TanStack Query cache; rows default, grid toggle
  in header/URL/localStorage.
- [x] **A11 QA + docs:** check/tests/build; filter and row/gallery verification; docs updated.

### Milestone B — Saved, compare, collections, PWA (implemented)

- [x] **B1 Local store:** IndexedDB wrappers, typed entities, v3 `__localStore` merge envelope
  (per-key stamps/tombstones), newest-durable-candidate selection with cross-tab hybrid merge,
  queued persistence status/quota pruning/retry (`LocalStoreNotice`), sanitize/migrate version,
  client hydration hook and narrow subscription hooks; unit tests.
- [x] **B2 Save/compare actions:** wire buttons in rows/ad page/saved; compare tray; `/compare`
  table with shared/different highlighting; max-4 rule; collection picker + notes.
- [x] **B3 Saved page:** Ads / Searches / Collections tabs, empty states, search rerun,
  export/import/clear; guest state; account sync hooks.
- [x] **B4 PWA:** manifest + icons + theme, hand-written service worker with revisioned
  `reklama55-*` v3 caches, critical vs optional precache and build-revision hashing, allowlisted
  200 HTML route shells, bounded 160-entry visual cache, 4 s navigation timeout fallback; never
  caches `/api/*`, `/_serverFn*`, or cross-origin data; offline saved view, user-confirmed updates
  (no automatic `skipWaiting`), install UI; minimal tests for manifest/SW/update/store.

### Milestone C — Agent layer (implemented)

- [x] **C1 Tool strategy + specs:** user goals, starting states, role-plays, variations and
  self-critique; tool schema/evals definitions; consolidated page-scoped tool set.
- [x] **C2 Tool registry + WebMCP React:** `defineTool`, JSON Schema generation, serializers,
  structured errors, `useWebMCP` integration, feature detection, `waitForToolsUntil`, AbortSignal
  cleanup, UI sync helpers; tests with fake `document.modelContext`.
- [x] **C3 Tools implementation:** 9 public tools implemented; account/initiate write tools
  intentionally omitted.
- [x] **C4 `/agent` playground + agent surfaces:** live panel, `/api/v1` Hono mount, OpenAPI 3.1,
  `/llms.txt`, read-only `/mcp`, JSON-LD, sitemap, rate limits; SSR readability.
- **AI assistant (implemented):** `/agent` is now a streaming chat assistant (AI SDK 7 + OpenCode Go `deepseek-v4.1-flash`, low reasoning, `OPENCODE_API_KEY`, `x-opencode-session`) with structured server read tools, client UI actions for local search/save/compare, local history persistence and contextual entry points. The deterministic smart-search parser was removed; search is keyword + explicit structured fields. The WebMCP playground moved to `/agent/playground`.

### Milestone D — Accounts & writes (implemented)

- [x] **D1 Integration notes + docs:** documented observed request/response behaviour and error
  mapping in `docs/upstream-api.md`; proxy restricted to GET/POST + exact upload POST with body
  caps.
- [x] **D2 Session BFF:** D1 `sessions` migration, hashed session ids, AES-GCM encrypted upstream
  tokens, cookie flags, origin + `x-r5-csrf` checks, `AUTH_RATE_LIMITER` fail-closed scopes,
  `/api/v1/account/*` routes/UI for login/register/forgot/resend/logout/me, upstream 401 clearing,
  no-store, security + session-flow tests.
- [x] **D3 Favorites/saved searches sync:** BFF integration; first-link local merge (push
  local-only, pull account-only) with canonical dedupe; account-authoritative background resync
  (page open, focus/visibility, reconnect, 5-minute visible polling); shared optimistic saved
  actions with rollback; tests.
- [x] **D4 Messaging:** inbox received/posted tabs with unread counts, thread view, reply, mark
  read, delete with confirm, contract-safe HTML stripping/attachment allowlist, refetch on
  focus/refresh, loading/error/empty states.
- [x] **D5 My ads + posting:** my-ads list/pagination/status/stats, delete confirm; dynamic
  category-driven posting wizard (`GetPlaceAdForm` normalized schema incl. brand → model
  dependency, chips/combobox/number/city-municipality cascade), client-side + server validation,
  photo upload (JPEG/PNG/WebP ≤6 MB magic-byte checks), preview/reorder/main image/remove, local
  draft autosave/restore/clear, preview + explicit publish confirmation, double-submit guard, edit
  prefill with locked title + delete; profile edit and password change. The photo-first composer
  converts HEIC/HEIF locally and offers optional structured AI drafting alongside manual entry.
  Includes streamed progress, category-specific discovery, optional public product research,
  one skippable clarification step and description-only additions.
  Both paths use the same validated form and buyer preview; publishing stays seller-controlled.
- [x] **D6 Account QA:** session/sync/message/posting/profile flows and validation errors covered
  by unit/RTL tests and manual checks; mobile/desktop overflow checks; logs audited for no
  tokens/passwords; docs/security updated.

### Milestone E — Hardening (implemented)

- [x] **E1 UI/a11y/perf pass:** browser QA at 1440/375/320 widths, console cleanliness, mobile
  overflow checks, reviewer audit findings fixed (price-context stratified sampling, brand-hub
  fail-closed filter guard + lightweight loader, JSON-LD parity, suggestion dismissal,
  punctuation suggestions, price-context currency toggle).
- [x] **E2 SEO/security/observability:** metadata/canonical/hreflang/JSON-LD/sitemap; CSP/security
  headers; rate limits; structured logs; error reporting. CSP currently allows `'unsafe-inline'`
  scripts/styles (inline hydration + JSON-LD/React style); nonce/hash migration is future
  hardening.
- [x] **E3 Final verification:** `bun run check`, `bun run typecheck:official`, `bun test`,
  `bun run build`, `bun run check:client-secrets`; live checks incl. bounded post-deploy smoke;
  README/docs/AGENTS/NOTICE alignment.

---

## 5. Resolved notes and open items

- **Multi-value filters:** resolved — degrade to single-select rather than sending unreliable
  repeated/comma values.
- **Parent-category filter behaviour:** resolved — no composite parent schemas; child drill-down
  only.
- **Filter schema labels:** resolved — `GetSearchProperties` "no parameters" / 404 responses are
  treated as empty schemas and cached (including empty); unknown control types fall back safely.
- **Production container cold start after idle:** open — first-request latency once the container
  sleeps is unmeasured; tune the 2-minute timeout / client proxy timeout if needed for a deployment.
- **Price context on ad pages:** implemented with a structured comparable engine —
  `src/lib/price-context.ts`, `src/lib/price-cohorts.ts`, `src/lib/price-analysis.ts`,
  `src/lib/price-model.ts`, `src/server/services/price-context.server.ts`,
  `src/server/price-context.functions.ts`, `src/components/PriceContextCard.tsx`; category-family
  profiles (cars brand+model-required tiers; property area-band/city/rooms; electronics
  brand+model+storage/condition; conservative generic multi-attribute) mapped from detail specs
  (`AdSpec.valueId` preserved) + category filter schema and sanitized against it; price-sorted
  searches sampled across first/middle/last pages (max 3 pages/tier, 60 prices cap), robust
  log-price outlier trimming, quartile typical range, conservative reliability fences
  (`suspicious-low`/`suspicious-high` returned for agents/API/MCP, UI hides unreliable context),
  gated robust log-linear model-regression fallback for sparse car/property cohorts (year/mileage
  or log-area, quality gates + widened prediction bounds), 1h service cache (`price-context:v2`),
  minimum sample 4, ±10% position band, structured criteria/filters for display and search links,
  disclosed caveat; honors €/MKD display toggle.
- **Price-guide pages (`/{locale}/prices`, `/{locale}/prices/{slug}`):** implemented —
  `src/lib/price-guides.ts` (static verified car-model seeds resolving model options from the live
  schema aliases, four bounded year bands, paths/SEO/JSON-LD helpers, comparable matcher),
  `src/server/services/price-guides.server.ts` + `src/server/price-guide.functions.ts`
  (`price-guide:v1:<slug>` 1h cache, max 16 bounded search calls: overall cohort + active page +
  year bands, fixed EUR/MKD comparable stats only, min sample 4, skipped bands, static registry
  guard before any upstream call), routes/components (`PriceGuideIndexPage`, `PriceGuidePage`:
  criteria chips, typical range/median/sample, year-band table, active listings capped 6, exact
  filtered-search CTA, no Offer/aggregate valuation JSON-LD), static sitemap entries, noindex
  fallback when unavailable/insufficient, and a matching-guide link from `PriceContextCard`.
  See `docs/price-guides.md`.
- **Category hub pages (`/{locale}/c/{categorySlug}`):** implemented — curated categories with
  children, listings, related hubs, canonical/hreflang, BreadcrumbList + CollectionPage/ItemList
  JSON-LD and sitemap entries.
- **Brand hubs (`/{locale}/b/{brandSlug}`):** implemented — 74 verified seed brands across cars
  (30), phones (13), laptops (8), tablets (8), TVs (7), cameras (8); brand logo hero, model chips
  (cars via `f32` parent values), 12-item listing grid, related brands, JSON-LD, sitemap entries;
  search suggestions deep-link into category + brand filter.
- **WebMCP evals:** cases in `docs/webmcp/evals.json` (14 cases) are included but not run in CI;
  they require an external evaluation setup with a model provider.

---

## 6. Visual enrichment, browse rail and discovery (implemented)

- [x] **V1 Category illustrations:** `CategoryVisual`/`CategoryVisualTile` + generated manifest
  covering observed taxonomy nodes with level-1/2 SVG glyphs in
  `public/illustrations/categories/`, subject glyphs in `public/illustrations/subjects/`, and 9
  redesigned body silhouettes in `public/illustrations/body-types/`; no Lucide fallback; strict
  SVG constraints validated by `test/visual-assets.test.ts`.
- [x] **V2 Brand marks:** `BrandLogo` + `src/lib/brand-logos.ts` alias registry and monochrome
  Simple Icons SVG subset in `public/logos/brands/` (83 assets, CC0 notice in
  `THIRD_PARTY_NOTICES.md`, CSS mask tint, monogram fallback, no runtime fetching).
- [x] **V3 Illustrated home directory:** responsive cards with `CategoryVisual` and direct
  subcategory links; `AllCategoriesGrid` disclosure for the remaining top-level categories.
- [x] **V4 BrowseRail + hero filters:** top-row `BrowseRail` on search (sibling/child category
  tiles, parent “All” tile), category picker and filter hints; `src/lib/filter-heroes.ts` hero
  configs for 18 category IDs (cars body/brand/fuel, motorcycles, real estate, phones, computers,
  TVs, cameras, fashion type+swatches, bicycles, jobs) with `toggleSelectFilterState` URL toggles
  and brand logo rows; no invented counts.
- [x] **V5 Listing facts & cues:** `src/lib/listing-facts.ts` price-per-m², negotiable cue, “Ново
  денес / New today” chip; ad page video badge, price/m² line, source-report link, price-context
  card and safety notes.
- [x] **V6 Local discovery & display currency:** `recentlyViewed` (cap 12) and `displayCurrency`
  in local-store with sanitize/merge; `RecentlyViewedTracker`, `RecentSearchRecorder`,
  `RecentActivity` on home (clear actions); `CurrencyToggle` in header/mobile menu and
  `formatPriceInCurrency` (pegged 61.5, `≈` converted marker) across listing surfaces.
- [x] **V7 Category + brand hubs & sitemap:** curated category hubs `/{locale}/c/{slug}`; brand
  hubs `src/lib/brand-hubs.ts` + `src/features/categories/BrandHubPage.tsx` +
  `src/routes/$locale.b.$slug.tsx` with verified seeds; breadcrumbs/canonical/hreflang/JSON-LD;
  sitemap includes hub and brand URL pairs.
- [x] **V8 Search suggestions & recovery:** pure `src/lib/search-suggestions.ts` (categories/
  brands/cities, max 9), accessible search-strip combobox with keyboard navigation and logo/icon
  suggestions; `SearchEmpty` optional `state` recovery chips wired in `SearchPage`.
- [x] **V9 Verification:** check/tests/build; reviewer fixes (price-context stratified sampling,
  brand-hub fail-closed filter guard + lightweight loader, visible-list JSON-LD parity, suggestion
  panel dismissal, punctuation-only suggestions, price-context card currency toggle).
- [x] **V10 Brand hero row + sidebar dropdown:** brand hero filters render as scroll-snap chip rows
  with leading „Сите“, `BrandLogo` marks/monograms, selected-chip auto-scroll and an inline heading
  search trigger that filters chips in place; `normalizeFilterSchema` uses wrapped chips for ≤12
  options and searchable comboboxes for 13+.
- [x] **V11 Editorial ordering priors:** static relevance ordering across surfaces
  (`src/lib/ordering.ts`, `src/lib/ordering-priors.ts`): curated top-level/branch orders, low-
  priority demotion, tree pre-order picker/index, curated filter priority/primary grouping,
  semantic option orders, popular brand tiers followed by alphabetical order, "other/not
  important" demoted, suggestions keep match score then curated order; API/MCP share prior order.
  No counts/facet claims, no personalization, no extra API calls.
- **Notes:** illustration/logo assets are not added to the service-worker precache; they load on
  demand and are cached at runtime in the bounded `visuals` cache (160 entries). Semantic hero
  filter options always come from the live schema; categories with empty schemas show category
  tiles only. The local store is at `STORAGE_VERSION = 3` with the `__localStore` merge envelope
  (legacy v3 payloads without it remain readable); bump the version and sanitize on shape changes.

---

## 7. Custom content iconography (implemented)

- [x] **C1 Family & taxonomy coverage:** one custom ink+tone SVG family for content iconography,
  no Lucide/emoji mixing. `src/lib/category-icon-map.ts` maps observed category IDs to a same-
  family glyph: 382 unique level-1/2 SVGs (`CATEGORY_PRIMARY_SLUGS` in
  `public/illustrations/categories/`), level-3/4 inherited from the closest L1/L2 ancestor with
  reviewed semantic overrides, unknown IDs via keyword rules/`other.svg`. Family rules: 64×64
  viewBox, ink `#101417` + white/butter/sky/mint/coral/peach/lilac palette, bold 2.5 outlines,
  <4 KB, no text/gradients/filters/rasters.
- [x] **C2 Asset creation:** all 382 category illustrations use simple vector shapes on a 64px
  grid with rounded ink outlines and flat fills. The subject glyphs follow the same rules.
  Extra subject glyphs cover search, resolution, person,
  education, license, languages, laptop and all-categories concepts.
- [x] **C3 Subject glyph system & renderers:** `SubjectVisual` + `src/lib/subject-icons.ts`
  (**99 slugs** in `public/illustrations/subjects/`): 35 core filter/spec subjects, 5 extra fuel
  variants, 8 motorcycle types, 7 home types, 3 property conditions, 3 land types, 2 bike types,
  8 extras, plus 28 value-aware subjects (gearbox manual/auto, drivetrain, doors, wheel, weight,
  lift, balcony, document, dimensions, volume, energy-class, gpu, battery, panel-type, network,
  size, material, movement, age, employment, experience, remote, schedule, condition-new, hours,
  paw, lens). `FilterIcon`/`FilterIconChip`/`FilterIconTile` render subject glyphs via
  `filterIconFor` (no Lucide fallback); rules are ordered so technical tokens win over generic
  model/size/type, key override `f185` → `screen`, plus resolution and job-filter mappings.
  `SpecTiles`/`SpecGrid`/`ComparePage` map descriptors to visual tiles; `FilterForm` core fields
  use `search`/`map-pin`/`price` subjects.
- [x] **C4 Category surface migration:** removed `CategoryIcon` (Lucide) and migrated every
  category surface to `CategoryVisual`/`CategoryVisualTile`: home tiles, AllCategoriesGrid,
  BrowseRail sibling/child tiles + parent `all-categories` tile, CategoryPicker trigger/listbox,
  SearchStrip suggestions, SearchPage category chip/breadcrumb, category & brand hubs,
  `ListingRow`, `AdCard`, `AdPage`, saved ads/searches and footer category links.
  `search-suggestions.ts` carries tone only.
- [x] **C5 Body types & hero option glyphs:** all 9 car body silhouettes have unmistakable
  proportions (short single-window city car, 5-door hatchback, three-box sedan, long-roof estate,
  one-box minivan, high-clearance SUV with roof rails, open-top convertible, low fastback coupe,
  pickup for Other); viewBox 0 0 96 56, rendered 60×35 in the body-type row.
  `BodyTypeRow` uses live options, with the selected tile highlighted in butter.
- [x] **C6 Asset & mapping tests:** `test/visual-assets.test.ts` enforces exact directory coverage
  (382 categories, 99 subjects, 9 body types), manifest count (1,440) and primary slug uniqueness,
  palette/viewBox/size/forbidden-markup rules, subject image rendering in spec tiles, and
  filter-subject mappings; home/browse-rail/search-strip/search-suggestions/filter-heroes tests
  updated.
- [x] **C7 Value-aware badge system:** `src/lib/spec-visuals.ts` adds category-family profiles,
  truthful parsers (floor stacks, room/seat/bath tallies, storage/inches frames, condition/land/
  home glyphs, material swatches) and brand/model/property/land identity extraction; `SpecPills.tsx`
  renders `SpecIdentityLine`, `SpecTiles` (row/compact/passport/large variants, wrapping, `+N`
  visual passport) and `SpecGrid`; `ListingRow`, `AdCard`, `AdPage` specs and `ComparePage` share
  the renderers; `AdStamps.tsx` adds price tag variants and distinct status stamps with computed
  discounts; `RowEnrichmentProvider` + `ResultCard` lazily enrich every visible card on search,
  home, hubs and related sections; `test/spec-visuals.test.ts`, row-component and listing-fact
  tests cover the system.
- [x] **C8 Documentation:** updated `docs/design.md`, `docs/spec.md`, `docs/upstream-api.md`,
  `docs/plan.md`, `AGENTS.md`, `README.md`.
- [x] **C9 Verification:** targeted tests, typecheck, build, formatting/linting on touched files;
  local smoke across home tiles, cars search (category row, body silhouettes, brand row, fuel
  chips, hero labels, spec tiles), houses, motorcycles and category hub pages; no asset 404s or
  console errors.

---

## 8. UI/UX cleanup slice (2026-12-16, implemented)

- [x] **U1 Header & preferences:** compact white sticky header (`h-16`), concise desktop primary nav
  (account moved to the right utility cluster), one prominent `Објави оглас` CTA, and
  `PreferencesMenu` grouping language (`МК`/`EN` real links preserving path/query) and `€`/`MKD`
  display toggles in one accessible popover (also inside the mobile menu). `switchLocaleHref`
  keeps the current locale pathname intact; shell tests cover popover, focus restore and mobile
  menu.
- [x] **U2 Single filter source of truth:** `BrowseRail` is category-only (top-level/sibling/child/
  parent tiles, no hero quick-filter rows, no inline brand search); `filter-heroes.ts` keeps only
  shared value mappings (`carBodyVariant`, `colorSwatchHex`, `fuelVisualKey`, `fuelSubjectIcon`).
  Body type sits below the category rail. The sidebar `FilterForm` keeps brand, model, year
  and mileage primary, with fuel, gearbox and advanced controls under `Повеќе филтри`.
  Car `FILTER_PRIORITY` primary = brand/model/year/mileage; `getFilterSchema` cache key bumped to
  `filters:v2`.
- [x] **U3 Live filters & searchable controls:** desktop `FilterForm` applies selects/chips
  immediately (`replace`, `resetScroll: false`) and keyword/price/ranges after a ~350ms debounce
  without remounting/losing focus; external URL changes sync the draft; pending timers reset on
  reset/category changes. Mobile sheet keeps draft + sticky `Прикажи резултати`/Clear. Searchable
  comboboxes/pickers place the search input first in the popover, directly before the selectable
  `Сите/All` option; brand options show `BrandLogo`, fuel/body chips show custom fuel glyphs/body
  silhouettes. Tests cover live/debounced apply, no focus/remount loss, external sync, sheet
  batching and search-before-All ordering.
- [x] **U4 Results toolbar & section hierarchy:** extracted `ResultsToolbar` with source total plus
  loaded visible count info (no numbered pagination), uniform-height sort/view toggles, optional
  page action (assistant link), save search, and a single compact row of removable active-filter
  chips + clear all. Promoted/organic sections use calm text labels + hairline instead of tinted
  banners; cursor stream controls, Load more and hidden invalid-price dividers share the updated
  radius/border tokens.
- [x] **U5 Cards, inline visuals & fallback:** `SpecLine` renders one compact inline value-aware
  metadata row (tiny logo/glyph/silhouette/swatch/floor/tally + values, `·` separators, quiet `+N`
  passport trigger; no boxed tiles/micro-labels on cards; repeated brand/model identity text
  omitted, logo kept). Full visual tiles stay on ad detail `SpecGrid`, passport and compare.
  `SpecPills.tsx` sizing fixes both inline and compact body silhouettes. `ListingRow`/`AdCard` use
  straight `AdPriceTag` rail vs rotated photo variants, group previous price + `AdDiscountBadge`
  with price, show quiet status cues only (company/new/urgent; no duplicate “today” pill), clean
  2-line excerpts with decorative emoji/dingbats stripped via `stripDecorativeSymbols`, and
  `ListingFallback` (category illustration + `Нема слика`/`No photo`) replaces pattern-grid
  placeholders in rows/cards/ad gallery/thumbnails. Row galleries drop the default thumbnail strip;
  ad detail and lightbox keep thumbnails. Card price/m² now uses enriched specs too.
- [x] **U6 Tokens, docs & verification:** `--radius-card` tightened to 14px, lighter
  `shadow-card`/`shadow-lift`, consistent `border-line` hairlines; updated `docs/design.md`,
  `docs/spec.md` and this section; `bun run check`, `bun test` (414 pass) and `bun run build`
  pass; desktop/mobile browser smoke confirmed header, category rail, toolbar, sidebar live
  filters, brand combobox (search before All), cards and grid view with no layout overflow.

---

## 9. Filter ordering, composed brand+model, tree category picker (2026-12-16, implemented)

- [x] **Identity tier:** `identityControlKeys` / `identityPairForSchema` derive brand-like
  controls and their dependent model from the schema; `FilterForm` renders them above the common
  fields (`Category → identity → keyword → location → price → remaining primary → more`), with a
  neutral keyword placeholder when identity is present. `FILTER_PRIORITY` adds curated entries for
  children's clothing and shoes (`401–404`) with semantic colour ordering.
- [x] **`BrandModelField`:** one searchable combobox for brand + dependent model (built from
  option `parentValue` pairs), brand drill-down keeps models open, brand-only and clear states,
  single batched URL/filter update; standalone brand controls keep their existing select UI in the
  identity slot. `filters:v3` cache key.
- [x] **Tree `CategoryPicker`:** starts at the active branch with breadcrumb and rich category
  tiles; branch rows drill into children, „Сите/All“ selects the branch, leaves select directly;
  search switches to flat results and clearing returns to the tree; inline sheet variant supported.
- [x] **Verification:** ordering/filter/filter-form RTL tests cover identity detection, composed
  parent/model selection, mobile batching, tree drill/search and curation; docs updated.

---

## 10. Open Graph cards + metadata/SEO upgrade (2026-12-16, implemented)

- [x] **Metadata builder:** `src/lib/page-head.ts` centralizes complete Open Graph + Twitter metadata for every route: localized title/description/robots, `og:title/description/type/url/site_name/locale/locale:alternate/image/secure_url/type/width/height/alt`, `twitter:card=summary_large_image` + title/description/image/alt, absolute 1200×630 PNG card URLs, canonical + `mk`/`en`/`x-default` alternates only on indexable pages, and safe noindex fallbacks for missing/404 routes. Ads add `og:type=product` and `product:price:amount/currency/availability` only for fixed known prices. Listing text is plain-sanitized and length-clamped; share titles drop the trailing brand suffix while document titles keep it. All route heads migrated; root keeps document essentials plus a complete safe fallback without duplicate tags.
- [x] **OG image service:** server-only `src/server/og/` renders PNG cards with Satori (`satori/standalone` + layout WASM) and `@resvg/resvg-wasm`, bundled Cyrillic+Latin static WOFF2 subsets (Unbounded 700/800, Onest 400/500/700; OFL notices included) and design-token templates. Routes: `/og/{locale}/{home|search|agent|playground|saved|compare|account|post|edit|default}.png`, `/og/{locale}/c/{slug}.png`, `/og/{locale}/b/{slug}.png`, `/og/{locale}/ad/{id}.png`. Ad cards use a split photo + paper info panel with rotated butter price sticker, sanitized title/category, location/date/id and truthful badges; no-photo/failure uses a category-tone no-photo layout. Ad photos are server-fetched only from allowlisted HTTPS Reklama5/r5 hosts with manual redirects, 1.5 s timeout, 3 MB cap and JPEG/PNG sniffing. GET/HEAD only; invalid routes 404 no-store, non-GET/HEAD 405; generated cards edge-cache via Cache API (static/hubs 1 h browser/24 h edge, ads 30 min/1 h edge), with prebuilt locale fallback PNGs (`public/og/` + embedded) on missing ads/render failure. `/og/*` gets CORP cross-origin; no API bucket, OpenAPI/MCP or service-worker precache changes.
- [x] **Route indexability:** index home, category/brand hubs, existing ads, agent, and only clean search landings (base, category-only, city-only); keyword query, price bounds, property filters, non-default sort and combined category+city become `noindex, follow` (legacy `page` is ignored/canonicalized). `saved`, `compare` and `agent/playground` are `noindex, follow`; `account`, `post` and `post/{id}` are `noindex, nofollow`; missing/404 pages render noindex defaults with no canonical/hreflang. All pages (including noindex) still emit complete OG/Twitter metadata.
- [x] **Canonical/sitemap/robots:** The request-origin sitemap index links curated bilingual pages and an optional recent ad sitemap. Exclude observed noindex pairs, redirect sitemap queries to clean URLs, and never fetch the catalog for discovery. See [API](./api.md) and [IndexNow](./deployment.md#optional-indexnow).
- [x] **Structured data:** truthful IDs added to the existing graph — WebSite + embedded Organization IDs, Product + Offer IDs, CollectionPage `@id` and WebSite `isPartOf` reference; existing Product/Offer/CollectionPage/BreadcrumbList/ItemList fields unchanged and no invented brand/condition/ratings/counts. Ads emit `Product` only for goods with a fixed price and at least one photo (otherwise `WebPage`); the Offer carries `InStock` because removed ads 404. Shipping, return policy and GTIN are omitted on purpose: Reklama5 listings do not provide them.
- [x] **Origin guard:** deploy workflow validates repository variable `SITE_URL` with `scripts/check-site-url.mjs` before building; the script rejects missing/non-HTTPS/placeholder origins and is also used by `bun run deploy`. Sitemap/robots are request-origin safe; canonical/OG/JSON-LD still require build-time `VITE_SITE_URL`, which the guard enforces.
- [x] **Verification:** `bun run check` passes, full `bun test` passes (656 tests across 68 files), `bun run build` passes; fresh preview HTML checks cover MK/EN home, indexable vs filtered search, category/brand hubs, ads (photo + no-photo + missing), agent/playground, saved/compare/account/post/edit and 404s (single OG/robots/card tags, no `.example` in sitemap/robots, correct HTTP status/robots/canonical/hreflang); generated cards visually checked at 1200×630 with Cyrillic, long titles/prices, real ad photo, no-photo and fallback states; `/og/*` cache headers/CORP/Cache API key separation verified.

---

## 11. Launch alignment and hardening notes (2026-12-16, implemented)

- [x] **Attribution and notice:** promoted-result copy attributes flags to Reklama5 listing data and
  states that reklama55 does not sell promotion; footer, `/api/v1/meta` disclaimer and `/llms.txt`
  mirror the full NOTICE positioning (no affiliation/sponsorship/endorsement, no ads/subscriptions/
  fees/paid placements/sale of data/monetization, Reklama5 trademarks/content ownership and MIT
  scope). The bilingual `/{locale}/notice` page is linked from the footer, `noindex, follow` and
  excluded from the sitemap.
- [x] **Discovery metadata:** `/api/v1/meta` `mcpTools` and `/llms.txt` advertise the default ten
  read-only MCP tools (including `get_ad_images`); `ask_reklama55` is registered/advertised/callable
  only with server-only `MCP_ASK_ENABLED=true|1` (default off; eleven tools when enabled) and
  `/llms.txt` uses an unambiguous site-origin base URL.
  `/mcp` rejects cross-site browser requests (403) and non-JSON `Content-Type` (415); unknown
  numeric REST `cat`/`catId` return 404 `CATEGORY_NOT_FOUND`; OpenAPI documents 429/`Retry-After`.
- [x] **Account/session hardening:** session renewal is capped at 30 days absolute and emits a
  refreshed cookie only when expiry advances; password change revokes other sessions for the same
  user; JSON bodies are stream-read to 32 KB and multipart upload requests to 7 MB before parsing
  (413, no upstream call) with image bytes still capped at 6 MB.
- [x] **Saved sync ownership/status:** ownership epochs and per-account generations reject stale
  in-flight reconciles after logout, guest state, session expiry or account switch; account-linked
  saved ads/searches/collections detach while local data with no linked account stays intact;
  explicitly pending local additions are pushed and cleared without resurrecting remote deletions;
  SavedPage exposes idle/syncing/synced/error status with retry.
- [x] **Verification:** targeted shell/notice/API tests and `bun run build` pass (route tree
  regenerated for `/{locale}/notice`).

---

## 12. Calm spec presentation (2026-12-16, implemented)

- [x] **Flat spec cells (`SpecPills.tsx`):** `SpecTile`, the passport and `SpecGrid` drop boxed
  tiles, tinted icon slots, uppercase micro-labels and value frame pills. Cells render a small
  inline value visual (`SpecVisualSlot`) with a muted sentence-case label above a consistent bold
  plain value (`tabular-nums`), sharing the same layout across row/compact/passport/detail
  variants; `SpecIdentityLine` loses its boxed visual slot.
- [x] **Ad detail & passport:** `SpecGrid` renders a semantic `<dl>` hairline grid
  (`grid-cols-1 sm:grid-cols-2 xl:grid-cols-3`, border-top cells, all specs visible, profile order
  preserved); the `+N` passport renders the flat cells in a 1/2-column `<dl>` inside the existing
  dialog (Esc/outside-click/focus restore unchanged). `SpecTiles` uses the same flat cells with a
  quiet text `+N` trigger.
- [x] **Compare:** table row labels use inline subject visuals (`size="2xs"`) instead of boxed
  `size-7` icon slots; cell values use consistent `tabular-nums` typography. Functional
  same/different/missing highlights, status icons and legend stay unchanged.
- [x] **Docs & verification:** updated `docs/design.md` and `docs/spec.md`; updated
  `test/row-components.test.tsx` for flat cells, `<dl>` grids, visuals/order and passport.
  `bun run typecheck`, focused oxlint, targeted row/spec tests and `bun run build` pass.

---

## 13. Dynamic page-specific Open Graph cards (2026-12-16, implemented)

- [x] **Shared page summaries:** `src/lib/page-summary.ts` + `src/lib/page-copy.ts` build localized titles, share titles, descriptions, image alt text and typed card models from real data for search, home, category/brand hubs, URL-shared compare pages and ad head copy. Search copy includes actual result count, query, category/city, price bounds, resolved filter labels via schema/`describeActiveFilters` (raw `f*` keys are never shown), sort order and up to three real visible listings in page order with explicit promoted labels; zero results render an honest empty state. Hub copy includes active listing counts/category labels and live previews; home uses live total count/latest/featured previews or omits unknown counts; compare names compared ads/prices; ad copy adds location + sanitized excerpt. All listing/query text is plain-sanitized and clamped.
- [x] **Stateful OG URL contract:** `src/lib/og-card.ts` centralizes `OgCard` types, query serialization/parsing and paths. Search cards use `/og/{locale}/search.png?q=&cat=&city=&priceFrom=&priceTo=&sort=&f*` with stable key order, `view` omitted (presentation-only), strict allowlists/bounds (query ≤80, ≤16 filters, query URL ≤1024, positive int/price checks), duplicate/unknown/malformed rejection and base-card fallback for oversized states. Compare cards use `/og/{locale}/compare.png?ids=1,2,3,4` (unique bounded IDs). Canonical/OG/robots rules are unchanged: filtered/sorted/keyword searches stay `noindex, follow`; clean landings stay indexable; all variants emit complete page-specific metadata.
- [x] **Dynamic card templates + handler:** `buildSummaryCardElement` renders a results-board card (paper left panel with eyebrow/title/live count/criteria chips; tone right panel with up to three/four real listing rows or an empty ticket). Ads add up to two truthful spec pills while keeping photo/price layout. Handler loads summaries through injectable loaders (`summary.server.ts` wires cached search/hub/home services; compare uses bounded public ad lookups), caches with canonical query-aware Cache API keys (`og-v3`), uses shorter dynamic TTLs (`max-age=300, s-maxage=900, stale-while-revalidate=86400`), serves fallback PNGs on lookup/render failure, logs no query strings, and rate-limits only uncached data-backed cards under `RATE_LIMITER` bucket `og` (`429`/`Retry-After`, fail-open missing binding). GET/HEAD/404/405, CORP, no API/OpenAPI/MCP/SW changes.
- [x] **Routes + verification:** home, search, category/brand hub, compare and ad route heads consume summaries (compare adds a lightweight loader for URL `ids`; local-only compare remains the static card). Targeted tests (`test/page-summary.test.ts`, `test/og.test.ts`, `test/page-head.test.ts`, hub/SEO/API tests), formatting/type checks, builds with and without `VITE_SITE_URL`, client-secret scan and preview visual/metadata/header checks cover MK/EN search states, empty results, hubs, home, compare, ads, caching and fallbacks.

---

## 14. Public MCP gallery images (2026-12-27, implemented)

- [x] **`get_ad_images` after `get_ad`:** tenth default read-only MCP tool (eleventh with opt-in `ask_reklama55`), returning `{ id, mode, total_images, images: [{ index, url }], failed_indices, next_start }` with `preview` (medium previews, default/cap 6), `detail` (big images, default/cap 3) and `urls` (big URLs, default/cap 12) modes, 1-based `start`/`limit` or unique positive 1-based `indices` (up to the mode cap); `preview`/`detail` append matching ordered native image blocks (`urls` adds none). `get_ad` adds `image_count` and `gallery_available`; `search_ads` and `similar_ads` include `image_count`.
- [x] **Safeguards and budgets:** photos are fetched only from allowlisted HTTPS Reklama5/r5 URLs under shared OG safeguards (manual redirects, 1.5 s timeout, 3 MB per-image cap, JPEG/PNG sniffing), at most 3 concurrent fetches, 4 MiB base64 aggregate, no visual redaction; dedicated fail-closed `AGENT_RATE_LIMITER` scope `agent:images:<ip>` (20/60 s). Optional `detail: "expanded"` budgets are 3000 characters for `search_ads` and 6000 for `get_ad`/`get_ads`/`compare_listings`; `get_ad_images` metadata is 3000 characters and remaining text outputs stay 1500. All clients can page with `next_start`; connector hosts may not render native image blocks.
- [x] **Discovery docs:** `/api/v1/meta`, `/llms.txt`, API/security/development/limitations docs and `AGENTS.md` synced to ten default (eleven opt-in) tools; WebMCP unchanged.

---

## 15. Search Console indexing follow-ups (2026-12-27, implemented)

- [x] **Canonical URL hygiene:** Worker entry 301-redirects production `http://` requests to `https://` and strips duplicate trailing slashes (`/mk/` → `/mk`) before routing (loopback dev hosts untouched); `/` redirects 301 to `/mk`. Clean curated category-only searches (`/search?cat=1`, `157`, `558`, …) 301 to their category hubs; filtered/query/city/sorted searches keep using the search page. Empty or invalid search landings (`?cat=999999`, zero-result states) and zero-listing category/brand hubs are `noindex, follow`; search loader-error fallbacks are noindex too.
- [x] **Internal linking & discovery:** home category tiles, footer category links, ad/search breadcrumbs and breadcrumb JSON-LD point curated top-level categories at `/{locale}/c/{slug}` hubs instead of duplicate `/search?cat=` landings; footer adds the `/prices` guides index; `/llms.txt` lists category hubs, brand hubs and car price guides alongside key pages.
- [x] **Snippet copy:** clean category-only search landings reuse the richer category landing description (live count, category label, offers/prices/locations) instead of the terse "N results · Category: …" string; base and city-only search landings get descriptive localized copy.
- [x] **Verification:** `bun run check`, targeted SEO/hub/summary/shell/worker tests, `bun run build`; preview checks confirm 301 hub redirects, noindex empty search, enriched `?cat=` metadata and hub/prices links in home HTML.

---

## 16. Owner recrawl requests and manual Search Console queue (2026-12-29, implemented)

- [x] **Owner action:** Account → My ads adds a general **Request recrawl** action for the owner's own live listings with truthful mk/en copy (Bing/IndexNow submission plus manual Google Search Console review queue, no indexing guarantee). Pending/cooldown listings show **Requested** with the date; success/error notices reflect the actual IndexNow outcome. No seller-specific IDs, env overrides or priority sitemap entries.
- [x] **Verification and limits:** `POST /api/v1/account/ads/:id/recrawl` requires the account session, verifies ownership through upstream `GetAdForEdit` and liveness through the public ad lookup (same 404 for missing and non-owned), uses the dedicated `AUTH_RATE_LIMITER` scope `recrawl`, enforces one open request per listing and account (partial unique index), a 7-day cooldown, 5 open requests per account and 50 globally, and keeps one bounded row per request for the manual GSC queue (30-day pending/retention, hourly 5,000-row completed-row cap, scheduled cleanup).
- [x] **Submission and state:** both canonical language URLs are sent directly through the existing IndexNow notification path (allowlist, global cooldown, dedupe, pending retry queue); disabled/throttled/failed outcomes still keep the manual review row and are reported honestly. The action never writes `sitemap_ad_observations`, so it does not reorder or evict the listing sitemap. `GET /api/v1/account/ads` merges the latest request state per item fail-soft.
- [x] **Docs and verification:** migrations `0007_ad_recrawl_requests.sql` and `0008_ad_recrawl_requests_owner_scope.sql`; API/security/deployment/design docs and `AGENTS.md` updated with the D1 operator queue queries. Tests cover ownership/liveness 404s, duplicate/cooldown/cap limits, IndexNow outcomes, bounded cleanup, the My Ads request UI, type checks, build and client-secret scan.
