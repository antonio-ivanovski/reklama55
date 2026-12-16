# reklama55 — complete v1 implementation plan

Last updated: 2026-12-16. This plan supersedes earlier high-level delivery notes and turns the remaining v1 work into buildable specs and tasks. Product constraints live in `docs/spec.md`; upstream findings in `docs/upstream-api.md`; design in `docs/design.md`; skills rules in `docs/skills.md`; API/MCP reference in `docs/api.md`; security posture in `docs/security.md`; agent tool strategy in `docs/agent-tools.md`.

## 0. Locked decisions and ground rules

- **Stack:** Bun, React 19, TanStack Start/Router/Query on Cloudflare Workers, Zod 4, Hono (for `/api/*`), Tailwind v4, Oxlint + Oxfmt, tsrs (with official TypeScript parity check).
- **Rendering:** hybrid TanStack Start — SSR for public pages, client-only saved/account views, SPA-like navigation.
- **Production upstream:** Cloudflare Worker direct fetch is challenged by Reklama5. Production uses the `REKLAMA5_PROXY` container binding (`UPSTREAM_TRANSPORT=proxy`, allowlisted Python HTTP/1.1 proxy in a Durable Object-owned `lite` Cloudflare Container). Local dev uses `UPSTREAM_TRANSPORT=direct` in ignored `.dev.vars`. All calls still go through `src/server/upstream/client.server.ts`.
- **No cron/background jobs in v1:** no scheduled alert checks, price snapshots or Web Push. Web Push alerts and price-drop notifications are v2.
- **No Playwright/E2E/visual snapshots in v1:** `bun test` + React Testing Library + happy-dom, happy paths and regressions only.
- **Accounts and writes are in v1** through the same-origin account BFF. Gate A is met (captured/verified mobile auth/write protocol with test accounts, documented in `docs/upstream-api.md`); never invent a local credential store. Public API/MCP/WebMCP remain read-only with no account/write tools.
- **No full-catalog crawl/index.** Every feature works from live upstream search/detail endpoints plus bounded caching.
- **Agent tooling follows `.agents/skills/build-webmcp-tools`:** `document.modelContext`, React via `useWebMCP` from `use-webmcp-tool`, annotation/output budgets, structured tool errors, UI sync. Design goals/role-plays before schemas and code.
- **Done means:** `bun run check`, relevant `bun test`, `bun run build` pass; live happy path checked; mobile ≈375px and desktop ≈1440px usable; no secrets in client/logs; docs updated; deployed when asked.

Current state (2026-12-16): the foundation slice (MK/EN home, search, ad detail, deterministic smart search, container-proxy production path) was deployed earlier. Milestones A–C are implemented (committed; awaiting explicit deploy): schema-driven filters with 4-level category cascade, rows default view with gallery/specs/SSR + lazy enrichment, local-first saved/collections/saved searches/compare + PWA offline support, WebMCP tools + `/agent` playground, public read-only `/api/v1`, OpenAPI 3.1, `/llms.txt`, read-only `/mcp`, SEO/JSON-LD. **Milestone D (accounts/writes) is implemented** (Gate A met via live capture/verification; W1–W5): same-origin `/api/v1/account/*` BFF on D1 sessions (hashed session ids, AES-GCM encrypted upstream tokens, `__Host-r5_session` HttpOnly Secure SameSite=Lax cookie, origin + `x-r5-csrf` mutation checks, `AUTH_RATE_LIMITER`), real login/register/forgot-password/logout/me, profile edit + password change, favorites/saved-searches two-way sync with optimistic rollback, messages inbox/posted/thread/reply/mark-read/delete, my ads list/stats/edit/delete, dynamic category-driven posting wizard with photo upload/preview/reorder/main-photo/draft autosave/publish confirm, and capability flags enabled with official links for deletion/payments. Milestone E hardening code is in place (iconography/visual system, shell, CSP/security headers, rate limits, request IDs, structured error logs). The visual-enrichment and discovery slice (section 6) is also implemented: 382 custom category illustrations + 99 subject glyphs, 9 redesigned car body silhouettes, 83 monochrome brand marks, compact home tiles + all-categories grid, BrowseRail top-row category tabs with schema-driven hero quick filters, value-aware identity lines + visual spec tiles across rows/grid cards/ad detail/compare with lazy enrichment on every visible card, distinct status stamps and discount/negotiable price tag variants, price/m² and listing cues, ad price context, category hubs (15 curated) and brand hubs (74 brands), search suggestions + zero-result recovery, recently viewed/recent searches, and a €/MKD display toggle. Remaining: WebMCP eval run (no provider key), production deploy (pending explicit request).

---

## 1. Full category filtering system

### 1.1 Verified upstream behaviour

- `GetCategories` is a flat list of 1,440 categories across **4 levels** in the 2026-12-16 live snapshot (26 level-1, 356 level-2, 863 level-3, 195 level-4). Each row has `id`, `parentId`, `title`, `rank`, `hasChilds`, `level`; `id=0` is "All categories". Tree must be built by `parentId`, never by title.
- `GetSearchProperties?catId={id}` returns `[]` for many categories. In an 18-category random leaf sample, **all 18 had zero property controls**; filter-rich categories include cars (24), houses/villas (158), apartments (159), phones (559), desktop computers (581).
- Parent categories often have **no schema even when children do**: `catId=157` (Real estate) returns 0 controls while children 158/159 return 9/10. `catId=1` (Motor vehicles) returns 0 while child 24 returns 14.
- Upstream accepts child property keys on a parent category (e.g. `cat=157&f42_from=100` → 20,044; `cat=157&f46_from=80` → 26,645), but combining keys from different child schemas produced unexpected/overlapping counts (`f42_from=100&f46_from=80` = 20,044). Do not build composite parent schemas from child controls; offer child drill-down instead and verify each composite before enabling it.
- Every sampled control has `searchControlType=1` and behaves as a select; ranges are pairs of select controls `f<id>_from` / `f<id>_to` with preset numeric options. Normalizer must still tolerate other `searchControlType` / `isNumber` values by falling back to a numeric/text or generic select control.
- **Dependent options:** car models (`f32`, 2,514 items) carry `parentId` equal to the brand option value (`f31`, 70 items). Selecting a model without a brand is accepted by the API (`f32=421` → 380), but the UI should require a brand first and reset the model when the brand changes. Build the dependency from option `parentId` values, not hardcoded car logic.
- **Arbitrary range values are accepted:** `f42_from=111&f42_to=175` (not in the preset list) returned 1,264 results, and `f33_from=2015&f33_to=2018` worked. UI can use preset chips plus numeric inputs.
- There are **no facet counts** in the API. Never invent hit counts per option; only show the total from the Search response.

### 1.2 Domain model and normalizer

New server module `src/server/services/filters.server.ts` + shared types in `src/lib/filters.ts`:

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

1. Fetch by active category ID; cache positive **and empty** schemas (`filters:v1:cat:<id>`, 24h edge cache). Lazy fetch only for the active category; never prefetch all 1,440.
2. Drop placeholder items (value `0`, titles starting „Одберете…“ / „Изберете…“).
3. Pair `f<id>_from` and `f<id>_to` controls when both exist (same property/base ID): one range control; labels „Година“, „Километри“, „KW“, „Изградена површина“, „Број на соби“, „Спрат“; strip „Од/До“ from the shared label; derive unit from parentheses or option titles when present; sort numeric presets ascending.
4. Detect dependencies: if an option has a non-zero `parentValue` (from raw `parentId`) that appears in exactly one other control's option values, set `dependsOn` to that control key. Multiple valid parents → leave independent. Options with no parent apply to all parent values; filter the UI list by the selected parent.
5. Display heuristic: ≤12 options → `chips` (radio-style pill grid or toggle chips, multi-select checkboxes if `multiple`); 13+ → searchable `combobox`; dependent 2,500-model control always `combobox` with virtualization/limit.
6. Ordering & grouping: `src/lib/ordering.ts` + `src/lib/ordering-priors.ts` apply static editorial priors (curated top-level category order, curated level-2 family order per main branch, low-priority „останато/делови/опрема/other/parts/accessories“ demotion for long-tail siblings/options). Curated per-category filter-control priority (`FILTER_PRIORITY`, 23 rich categories: cars, motorcycles, property 158–174, phones, laptops/desktops/tablets, TVs, cameras, fashion 397–400, bicycles, jobs) sets both control order and the „primary“ set (e.g. cars: brand/model/body/fuel/year/km primary; apartments: type/condition/area/rooms/floor primary); uncurated schemas keep the fallback heuristic (first 5 standalone non-dependent controls + ranges primary). Closed option sets sort in fixed logical order (fuel, body, gearbox, condition, furnishing, heating, home/apartment/land/bike type, colours, emission class); brand/manufacturer controls use a small editorial popular tier then alphabetical; other lists keep upstream order with „other/not important“ last. Upstream `rank` is only the final deterministic tiebreak, never shown as counts. Every control always visible in the expanded panel — grouping never hides filters completely.
7. i18n overlay `src/lib/taxonomy-i18n.en.ts`: translate common control labels and option labels (fuel, transmission, condition, heating, color, Euro class, area/rooms labels, etc.) by source title for EN; untranslated labels fall back to source Macedonian with `lang="mk"`. Never machine-translate at request time.
8. If schema fetch/normalization fails, return `{ categoryId, controls: [] }` with a server log; common filters still work. Do not fail the whole search page.

### 1.3 Category cascade (levels 1–4)

The category hierarchy is the primary "sub-sub-category" mechanism.

- **Category picker:** searchable popover/modal tree on desktop and mobile sheet section. Shows breadcrumb path; selecting any level applies that category. Current category path is visible in breadcrumbs and as an active chip.
- **Drill-down chips:** when the active category has children, show its immediate children as horizontally wrapping chips below the heading/filter top („Подкатегории“ / „Narrow category“), each a link applying that child with property filters cleared. At level 1, offer top-level category tiles/scroll; after choosing level 2 or 3, offer next-level chips; leaf categories show none. This lets users walk 4 levels without a giant dropdown.
- **Parent with empty schema / children with schemas:** show children chips + short hint „Избери подкатегорија за повеќе филтри“ („Choose a subcategory for more filters“). Once a child such as „Станови“ is selected, its schema loads and filters appear.
- **All categories (`cat` absent):** show only common filters (keyword, category picker, city, price) plus a prompt to choose a category to unlock specific filters. No property filters until a category is active.
- **Changing category:** apply immediately (URL + loader), reset every `f*` key, keep `q`, `city`, `priceFrom`, `priceTo`, `sort`, `view`. Never send stale child filters to a new category.

### 1.4 Filters UI/UX

**Desktop (≥lg):** sticky left rail (`~290px`):
1. Category block: current breadcrumb, searchable picker trigger, drill-down child chips.
2. Core filters: keyword, city, price range (€), sort is in results header.
3. Dynamic controls for active category, primary first, „Уште филтри“ disclosure for the rest.
4. Draft state: users can change several controls before applying; „Прикажи резултати“ applies. Category drill-down applies immediately. „Исчисти“ resets filters via link. Active applied filters are chips above results with one-click removal.
5. Each selected control shows its value; dependent controls are disabled with hint „Прво избери марка“ until parent selected, and clear when parent changes.

**Mobile (<lg):** no persistent sidebar. Sticky row above results with `Филтри (N)` button + category chips horizontal scroll. Button opens a full-height bottom sheet:
- Draft state with sticky footer: „Прикажи резултати“ (primary) and „Исчисти“.
- Sections: category cascade, core filters, primary dynamic controls, collapsible more filters, dependent comboboxes inside the sheet.
- Category change inside the sheet resets draft property filters and loads the new schema (skeleton while loading).
- Close without applying discards draft; URL is unchanged.

**Controls:**
- Single select ≤12 options → radio-style chips; selected state uses ink/cobalt, not color alone.
- Multi-select → checkbox/toggle chips; URL stores repeated/comma-separated values only after verifying upstream accepts it; if upstream only honors one value, UI degrades to single-select. Verify with a test category before enabling multi.
- Combobox → searchable list, keyboard navigation, clear button, empty search message; handles thousands of models without rendering all nodes (cap visible results ~80 + search).
- Range → from/to numeric inputs (`inputMode="numeric"`, `min=0`) + preset chips (e.g. „до 100.000 km“, „2015+“); swap if from > to; empty = unbounded; show unit suffix. Year/floor ranges accept plain numbers.
- Price common filter stays custom (two numeric inputs in €, no preset restrictions).
- „No category-specific filters“ state shows compact hint under core filters; no empty checkbox groups.

**URL state:** extend `SearchUrlState` with `view?: 'rows' | 'grid'` and dynamic property filters `f<id>[_from|_to]` (validated key pattern and numeric value pattern; unknown keys dropped). Canonical URL keeps base keys + sorted `f*` keys; pagination/sort/view/category links preserve valid filters. Server parser extracts base state + `filters` map and re-validates filters against the active category's schema before calling upstream (drop invalid keys/dependent values). Smart-query parsing still applies after validation.

**New server functions/services:**
- `getFilterSchema(catId)` (cached, normalizer; used by search loader and client category change).
- `getSearchPageData` additionally returns `filterSchema` + child categories for active category (or client derives children from taxonomy already returned).
- `searchAds(params)` unchanged seam; receives sanitized `filters`.

### 1.5 Filter acceptance criteria

- Cars: brand → model dependent combobox works; changing brand clears model; brand+model+fuel+transmission+year/mileage ranges produce API results.
- Real estate: selecting level-1 „Недвижности“ shows child chips and core filters only; choosing „Станови“ loads apartment controls (area, rooms, floor, heating, condition); choosing „Куќи / Вили“ loads its different schema; no stale apartment filters in URL or request.
- Level-4 category (e.g. tyres: Motor vehicles → Auto parts → Tyres & rims → Tyres) is reachable via cascade and searchable picker; breadcrumb shows full path.
- Category with zero schema (e.g. Jobs) shows core filters + hint, no broken empty panel.
- Mobile sheet draft/apply/reset and desktop draft/apply both produce canonical URLs; reload reproduces exact filters; back button restores previous filter state.
- EN UI shows translated common labels; unknown labels fall back to MK without layout break.

---

## 2. Listing rows (default view), rich specs and galleries

### 2.1 View modes

- `view=rows` is the **default** results layout. `view=grid` is optional via a segmented icon toggle in the results header (rows icon default, grid icon second); persisted in URL (`view=grid` only; rows = absent) and remembered in localStorage for next visits when URL does not specify. Links (pagination, filters, sort) preserve `view`.
- Rows list is single-column, max content width matching current results area (~900–960px). Grid mode uses the existing `AdCard` (2–3 columns) with the same save/compare actions.
- No infinite scroll in v1; keep numbered pagination, 45 results/page.

### 2.2 Row anatomy

**Desktop row (≥md):** card with 3 zones, 16–20px padding, 1px line border, radius-card, hover shadow-lift:
1. **Gallery left (~300–320px, 4:3):** primary image with low-res → full-res upgrade, image count badge, prev/next arrows, low-res thumbnail strip (up to 5 + “+N”), click/„Види сите N слики“ opens lightbox. Promoted stamp overlays top-left.
2. **Body center (flex-1, min-w-0):** category + posted age eyebrow; title (2-line clamp, link to ad); rich spec pills row (wrap, up to 4 primary + „+N“ popover); description excerpt (2 lines, muted, only after enrichment); footer meta: location, seller type/company/verified, delivery/fixed-price badges if mapped later.
3. **Price/actions right (~170px):** price tag (yellow sticker, discount previous price struck-through), save button, compare button, „Види детали“ link/button; secondary external/source not here (kept on ad page).

**Mobile row (<md):** stacked card, full-bleed gallery pager top (4:3, swipeable, dots/count, arrows optional), then padding: badges + age, title, price + save/compare row, spec pills horizontal scroll/wrap, 2-line description excerpt, location/seller footer. Tap image opens lightbox; tap title/body opens ad; interactive controls never nested inside the title link.

**States:** promoted rows clearly labeled and separated in the existing promoted section; organic rows below. Loading skeleton for enrichment uses reserved lines to avoid layout shift. Missing image uses patterned placeholder. Missing description hides excerpt block.

### 2.3 Row gallery: low-res first, lazy full-res

Data from `Search` rows already includes an `images[]` list (big URLs). Extend normalized `AdSummary` with `images: AdImageSet[]` limited to the first 12 images:
`{ small: string; medium: string; big: string }` derived by swapping `/photos/(big|medium|small)/`; validate hosts via `sanitizeImageUrl`.

Behaviour:
1. Render low-res (`small`, capped quality) immediately with explicit aspect ratio, `loading="lazy"` for offscreen rows (first 2–3 rows eager), `decoding="async"`, width/height or aspect wrapper → zero CLS.
2. When a row approaches the viewport (IntersectionObserver, `rootMargin: 300px`), **lazily preload the full-res (`big`) primary image** using `new Image()` / `<link rel=preload>` logic, with `fetchPriority="low"`/`decoding="async"`. When loaded, upgrade the displayed image with a short opacity fade, keeping low-res as the fallback/underlay. Never block rendering on full-res; abort/ignore if the row unmounts or user navigates.
3. Other slides show low-res thumbnail/preview initially. When the user navigates the row carousel or opens the lightbox, load the active slide’s `big` image (with low-res placeholder) and preload adjacent (n−1, n+1) low-res; preload big only for the active/next slide on demand.
4. **Row carousel:** arrows (visible on hover/focus on desktop; always visible on touch), keyboard Left/Right when gallery focused, thumbnails clickable; index state resets per ad; `aria-label` per control; image alt: title + position.
5. **Lightbox/dialog:** full-screen (mobile) or large modal (desktop) with all images, next/prev buttons, keyboard arrows/Esc, thumbnail strip, counter, focus trap and restore focus, body scroll lock. Use a dialog primitive (Base UI/Radix or native `<dialog>` styled by tokens) that meets the accessibility floor. Lazy-load big slides on open; cache loaded images during the lightbox session.
6. Row thumbnail strip uses `small`, not big; `big` is never rendered for every thumbnail at once.
7. If `images[]` has one image: no arrows, badge optional. Zero images: placeholder, no lightbox trigger.
8. Save-data hint: when `navigator.connection?.saveData` is true, skip automatic full-res upgrade for non-visible rows and only load big on explicit open (progressive enhancement; safe optional check).

### 2.4 Rich specs UI

Two layers of data:
- **Immediate (from search row `subTitle`)**: split specs, each classified into semantic tokens (`year`, `mileage`, `power`, `area`, `rooms`, etc.) when patterns match.
- **Enriched (from `GetAdById.adProperties`)**: full property list with `propertyId`, label, value, valueDesc.

Presentation model `SpecPill`:
`{ key, label, value, icon, tone, numeric?, unit? }`. A shared `spec-presentation.ts` maps known property titles/propertyIds + units to icons from lucide (CalendarDays for year, Gauge for km, Zap for kW/HP, Fuel for fuel, Cog for transmission, Ruler for m², DoorOpen/Bed for rooms, Layers for floor, Flame for heating, Sparkles for condition, Palette/dot for color, MemoryStick/HardDrive/Cpu for tech, generic Tag otherwise).
- Car rows: year, mileage, power, fuel, transmission (up to 4 primary pills + more popover).
- Real estate: area, rooms, floor, heating/condition (area/room values with units).
- Generic categories: first 4 meaningful specs as `label: value` or value with unit; extra specs behind „+N“.
- Colors render a small swatch dot when the value matches a known color word (Црна/Бела/Сива/Сино/Црвена…); boolean values render check/cross text („Да/Не“, „Yes/No“); unknown values render plain text. Never show raw HTML.
- **Row:** pills wrap on desktop; horizontal scroll with fade on mobile if >3; „+N“ opens an accessible popover/sheet listing all specs in a 2-column grid. While enrichment is loading, render immediate pills from `subTitle`; when enriched specs arrive, replace/extend without shifting layout dramatically (reserve min-height).
- **Ad detail page:** reuse the same presentation in the specs section: grouped rich grid (icon tile + label + value), not a flat text list; keep all properties visible. This unifies the “rich spec” treatment across row and detail.
- **Translation overlay:** property labels/value descriptors in MK/EN; fallback to source with `lang="mk"`.

### 2.5 Description excerpt + row enrichment pipeline

Upstream `Search` does not return descriptions or full `adProperties`. Plan:

1. **Server service** `getAdEnrichment(ids: number[])` in `src/server/services/ads.server.ts`:
   - validate ids (integer, 1..12 per call, dedupe, cap 8 for a batch);
   - reuse cached `GetAdById/{id}` detail service (same cache as ad pages, TTL 3–10 min; currently 180s → raise detail cache to 10 min for enrichment reuse);
   - concurrency limit 4 per batch; partial failure tolerated (skip failed IDs, log);
   - return `Record<id, { descriptionExcerpt: string; specs: AdSpec[] }>`; excerpt = sanitized plain text, collapsed whitespace, trimmed to ~220 chars on word boundary + ellipsis.
   - Cache enrichment separately keyed by ids? Not needed; detail cache covers it.
2. **SSR first paint:** search page loader enriches the first **6** results (promoted + top organic combined order) in parallel via the service. These rows arrive with description + full specs for SEO/agents and LCP content, with a bounded latency cost (batch of 6 through cached detail). Remaining rows render immediately from search summaries (immediate pills, low-res gallery, no description yet).
3. **Client lazy enrichment:** client-side `IntersectionObserver` watches rows without enrichment; when rows are within ~400px of viewport, collect up to 6 IDs and call server fn `getRowEnrichments({ ids })`; merge into local Query cache keyed by ad ID; rows show skeleton lines until resolved. Deduplicate in-flight IDs; do not refetch already enriched IDs when navigating back (TanStack Query staleTime ~5 min). On error, leave summary state (no error toast spam).
4. **No-JS:** SSR-enriched first 6 rows still show specs + excerpt; later rows show specs from `subTitle` only. Acceptable graceful degradation.
5. **Upstream load:** 6 extra detail calls on first search SSR + ≤6 per batch on scroll; all cached; container proxy single instance. Cap detail request concurrency at 4 and timeout at existing 8s; failures degrade silently to summary rows.

### 2.6 Performance and accessibility

- `content-visibility: auto` + `contain-intrinsic-size` on rows; avoid layout thrash from images via aspect-ratio wrappers.
- Images: low-res immediate, lazy big, `fetchPriority` low for upgrades, abort preloads on unmount, no big images in DOM before upgrade; `alt` meaningful; lightbox focus trap/restore; arrows 44px hit targets.
- Keyboard: row title link, gallery arrows, save/compare buttons reachable in logical order; no focusable nested inside links; active filters and sheet controls labelled.
- Row data payload: keep 45 rows' image URLs limited (first 12 × 3 sizes is heavy; store only `images: string[]` big URLs + derive small/medium in component, keep count; or small + big pairs only). Decision: return `images: { small, big }[]` max 12 (medium optional in component) to limit dehydration size.
- RTL tests (minimal): row gallery next-image + low-res→full-res upgrade path (mock Image), lightbox open/close, spec pill fallback, description excerpt truncation, scroll enrichment happy path. Filter tests: schema normalization (range pairing, dependency, placeholder removal), URL sanitize, brand→model reset, apply/reset happy path.

---

## 3. Remaining v1 workstreams

### 3.1 Saved, compare, collections + PWA/offline

- IndexedDB store (`idb` or small wrapper) for `savedAds` (snapshot of AdSummary + detail when available), `collections` (named lists with notes), `savedSearches` (canonical `SearchUrlState` + label), `compare` (ordered ids, max 4), `drafts` (post-ad form later), `recentSearches`.
- Store hydration client-only; SSR renders guest/skeleton states without hydration mismatch. Cross-tab sync via `BroadcastChannel`/storage events.
- Actions on rows, ad page, search: Save, Compare. Compare tray (fixed bottom bar, count + open/clear) and `/compare?ids=…` table with sticky first column, shared/differing spec highlighting, remove, add-more link. Collections UI on `/{locale}/saved` tabs: Ads / Searches / Collections; create/rename/delete collection, add note per saved ad, export/import JSON, clear all.
- Saved searches run as links back to canonical search URL; alert toggles intentionally absent in v1 (no cron/Web Push). If login exists later, sync via upstream favorites/saved searches with local merge.
- PWA: manifest (`name`, icons 192/512/maskable, theme/background colors, display standalone, start_url `/{locale}`), service worker via Vite PWA/Workbox (app-shell precache, runtime cache for fonts/static assets, navigation fallback for offline; never cache authenticated or API responses blindly), install prompt after engagement, update prompt, offline banner; offline saved page works from IndexedDB. iOS install hint.
- Tests: RTL for save/unsave, compare count/limit, collection add/note, IDB wrapper happy path with fake-indexeddb or mocked store; no E2E.

### 3.2 Agent layer (WebMCP + agent surfaces)

Per `docs/skills.md` and `build-webmcp-tools` skill; design tools (Stages 2–4) before code.

- **Shared tool registry:** `defineTool` helper in `src/server/agent/` or `src/features/agent/`: Zod input/output schemas → clean JSON Schema objects for `inputSchema`/`outputSchema`; descriptions „what + when“; compact serializers keeping outputs ≤1,500 chars; errors resolved as `{ error, code, retryable }`; stable tool names ≤30 chars; parameter descriptions ≤150 chars.
- **WebMCP React integration:** use `useWebMCP` from `use-webmcp-tool`; feature-detect `document.modelContext`; call `waitForToolsUntil` where registration depends on route data; unregister on route leave via AbortSignal; no `navigator.modelContext` dependency. `/agent` displays live support status, registered tools, schemas, test buttons calling real `document.modelContext.getTools()` / `executeTool()`, example prompts, links to OpenAPI/MCP.
- **Page-scoped tools:** global `search_ads` (free-form query + structured category/city/price/filters/sort; updates UI; returns top compact results, total, applied, URL), `open_ad`; search page `get_filter_options` (active category controls/options, including dependency hints), `compare_ads`, `set_view`? (optional), account reads when signed in; ad page `get_current_ad` (no contact by default), `reveal_seller_contact` (updates UI, returns contact, `untrustedContentHint: true`); saved page `list_saved_ads`, `toggle_saved_ad`, `run_saved_search`; account reads and `initiate_*` staged writes only (draft ad/message/delete) that hand off to UI confirmation.
- **Annotations:** omit false values; `readOnlyHint` only on pure queries; navigation/`initiate_*` omit readOnly; `untrustedContentHint: true` on any tool output with ad/seller text; `consequentialHint: true` only for real irreversible actions (we avoid direct commits in v1, staging + UI confirmation).
- **Public API/agent surfaces:** Hono mounted in custom server entry for `/api/v1/*` (meta, taxonomy, search, filters, ads, similar, price context, row enrichments as internal/public), generated OpenAPI 3.1 at `/api/openapi.json`, `/llms.txt`, read-only `/mcp` remote MCP (public tools only, rate-limited, no PII), SSR JSON-LD (WebSite/SearchAction, BreadcrumbList, ItemList, Product/Offer or RealEstate listing, Organization/seller where valid), sitemap for taxonomy hubs, canonical/hreflang.
- **Tests:** tool schema/output validation with Ajv/Zod, polyfilled `document.modelContext` or fake hook context, RTL for `/agent` registration/test runner happy path; no browser E2E dependency.

### 3.3 Accounts, sync and writes (implemented — Gate A verified)

**Gate A — protocol capture (met 2026-12-16):** the Android APK was run against test accounts through mitmproxy and verified with live calls; login/register/forgot-password, favorites, saved searches, messages, dynamic ad forms, `AddUpdateAd`, delete, image upload, profile and password endpoints are documented in `docs/upstream-api.md` (Gate A section); capture artifacts stay outside the repo. Go/no-go: W1–W5 GO.

**Gate B — BFF sessions (implemented):** server-only upstream auth in `src/server/services/account.server.ts`; no passwords stored; D1 `sessions` (`migrations/0001_account_sessions.sql`, hashed session id, AES-GCM encrypted upstream token via `SESSION_ENCRYPTION_KEY` or a domain-separated `UPSTREAM_PROXY_TOKEN` derivation, user id, expiry with sliding renewal); `__Host-r5_session` Path=/ HttpOnly Secure SameSite=Lax cookie; same-origin + `x-r5-csrf: 1` mutation checks; `AUTH_RATE_LIMITER` scopes (`login`, `register`, `password`, `write`, fail-closed on binding errors); generic errors; no tokens/passwords in logs or HTML; `Cache-Control: no-store`; upstream 401 clears the session row and cookie. Account routes are excluded from wildcard CORS and the public API bucket and are not in OpenAPI/MCP.

**Tiers:**
- W1 identity: login, register, forgot password, logout, me, resend verification if supported.
- W2 favorites + saved searches sync: account source of truth upstream; merge local IDs on login; optimistic UI; saved page switches seamlessly.
- W3 messaging: inbox, unread count, conversation, reply, mark read; no realtime socket in v1 (refetch on focus/manual).
- W4 my ads: list, status, statistics if returned, dynamic edit form from `GetPlaceAdForm?catId`, create/edit via `AddUpdateAd`, photo upload via discovered multipart endpoint, draft autosave locally, preview + explicit publish confirmation, delete with confirm; double-submit guard.
- W5 profile basics + password change. Account deletion/premium payments link to official pages.
- Out unless trivial: social OAuth login, in-app payments, premium promotion purchase, background notifications.

**Proxy support (implemented):** container proxy + DO/client accept only `GET`/`POST` to `https://reklama5.mk/apiWeb/...` plus `POST` only to the exact `https://m.reklama5.mk/PlaceAd/apiUploadFiles` URL (no query), body cap 10 MB, response cap 6 MB, 20 s timeout, no redirects; shared token compared in constant time; never pass upstream tokens through logs. Worker direct mode enforces the same URL/method allowlist. **Upstream limitations documented:** `AddUpdateAd` ignores `adTitle` on update (edit UI locks the title), sending empty optional profile fields does not clear existing values, `ForgetPassword` emails a newly generated password (not a link), and 1×1/tiny images are rejected by upstream upload (`Image upload failed`).

### 3.4 Hardening and launch

- Accessibility pass (keyboard, focus, labels, live regions, contrast, reduced motion, 320px no overflow); run `web-design-guidelines` checklist on UI files.
- Performance budgets: p75 mobile LCP <2.5s, INP <200ms, CLS <0.1; initial route JS target ≤200KB gzip; font subsets; image lazy/upgrade; cache TTLs reviewed.
- Security: CSP, HSTS, frame/referrer/permissions headers; sanitize upstream content at boundary; allowlist image hosts; rate limits on API/MCP/auth; proxy allowlist reviewed; no secrets in repo/logs (`.dev.vars` ignored).
- Observability: structured logs with request IDs; Workers Logs/Traces already enabled; error reporting for server fn failures; event logging for proxy errors.
- i18n/SEO: metadata, canonical, hreflang mk/en, Open Graph, sitemap, category hub pages for top categories/cities.
- Upstream contract smoke script (manual/CI optional) using fixtures + live checks; graceful 503 state when upstream blocked (already implemented error boundaries + proxy).
- Docs: this plan, spec, upstream notes, README, AGENTS, runbook.

---

## 4. Task list

### Milestone A — Filters + row view (implemented)

- [x] **A1 Domain + schema:** extend `AdSummary` with image sets (small/big, max 12); add filter domain types; extend `SearchUrlState` (`view`, dynamic `f*` keys) with parse/serialize/sanitize; unit tests for URL round-trip and invalid-key dropping.
- [x] **A2 Filter service:** `filters.server.ts` fetch/cache/normalize; pair ranges, strip placeholders, detect option parent dependencies, grouping, EN overlay lookup, empty-schema caching, graceful failure; unit tests for normalization cases (cars, apartments, villas, empty schema, hypothetical `searchControlType != 1` fallback).
- [x] **A3 Category cascade data:** tree helpers (children, breadcrumb, level path, searchable flat index with parent names) + `getFilterSchema` server fn; verify categories 1/157/158/159/24/level-4 path.
- [x] **A4 Filter UI desktop:** category picker + drill-down chips; FilterForm controlled draft state; chips/combobox/dependent combobox/ranges/multi; primary vs more grouping; Apply/Reset; active filter chips with remove links; URL writes; loading skeletons.
- [x] **A5 Filter UI mobile:** bottom sheet with draft/apply/reset, category cascade, scroll inside sheet, focus trap, body scroll lock, schema-loading state.
- [x] **A6 Search loader updates:** load schema for active category; validate/sanitize filters against schema; keep smart query merge; pass schema + child categories + view to page; no stale filters across category change.
- [x] **A7 Gallery primitives:** `RowGallery` with low-res immediate, lazy full-res upgrade for visible rows, arrows/thumbs index, save-data check, lightbox dialog with keyboard/focus restore/lazy big slides; RTL tests for next-image + lightbox + upgrade.
- [x] **A8 Rich spec presentation:** `spec-presentation.ts` mapping icons/formatting/EN overlay; `SpecPills` row component (primary 4 + more popover) and reusable rich spec grid on ad detail; fallback for unknown specs; RTL tests.
- [x] **A9 Row enrichment service + server fn:** `getRowEnrichments` (≤6–8 IDs, concurrency 4, excerpt ~220 chars, detail cache raise to 10 min, partial failures); SSR enrich first 6 rows in search loader; unit tests for excerpt/merge.
- [x] **A10 ListingRow + view toggle:** desktop 3-zone and mobile stacked row; description excerpt with lazy enrichment via IntersectionObserver + TanStack Query cache; immediate subTitle pills then enriched specs; skeleton; save/compare placeholders wired to local store or hidden until Milestone B (no dead controls); rows default, grid toggle in header/URL/localStorage; update grid cards to use new image sets/gallery? (grid keeps static cover).
- [ ] **A11 QA + docs + deploy:** run check/tests/build; live verify cars filters (brand→model→fuel→year), apartments vs houses schemas, level-4 tyres path, empty-schema category, row gallery/full-res behavior, mobile/desktop; update docs; deploy and re-verify production. — **Non-deploy work complete; production deploy awaits explicit user request.**

### Milestone B — Saved, compare, collections, PWA (implemented)

- [x] **B1 Local store:** IndexedDB wrappers, typed entities, cross-tab sync, sanitize/migrate version, client hydration hook; unit tests.
- [x] **B2 Save/compare actions:** wire buttons in rows/ad page/saved; compare tray; `/compare` table with shared/different highlighting; max-4 rule; collection picker + notes.
- [x] **B3 Saved page:** Ads / Searches / Collections tabs, empty states, search rerun, export/import/clear; guest state; sync hooks ready for accounts.
- [x] **B4 PWA:** manifest + icons + theme, Workbox service worker (shell/static caching, offline fallback, update prompt), offline saved view, install UI, iOS hint; verify build + offline behavior manually; minimal tests for manifest/store. — **Note:** implemented with a hand-written service worker (`public/sw.template.js` + `scripts/build-sw.mjs` injected into `dist/client/sw.js`) instead of Workbox; caches static assets + route shells only, never `/api/*`, `/_serverFn*`, or cross-origin data.

### Milestone C — Agent layer (implemented)

Status: C1–C4 implemented. The WebMCP eval suite (`docs/webmcp/evals.json`) was **not run** because no LLM provider key is configured; this decision is recorded in `docs/agent-tools.md`. No account read tools or `initiate_*` write tools are registered: accounts/writes live behind the same-origin BFF and public WebMCP/MCP/OpenAPI stay read-only.

- [x] **C1 Tool strategy + specs:** complete WebMCP Stages 1–4 (user goals, starting states, role-plays, variations/self-critique); write tool schema/evals definitions in docs; choose consolidated page-scoped tool set.
- [x] **C2 Tool registry + WebMCP React:** `defineTool`, JSON Schema generation, serializers, structured errors, `useWebMCP` integration, feature detection, `waitForToolsUntil`, AbortSignal cleanup, UI sync helpers; unit tests with fake document.modelContext.
- [x] **C3 Tools implementation:** search/filter options/compare/get ad/contact reveal/saved/account read + `initiate_*` staged writes; validate every output against schemas; test happy path + error path. — Account/initiate write tools intentionally omitted (gated); 9 public tools implemented.
- [x] **C4 `/agent` playground + agent surfaces:** page with live status/tools/test runner/prompts; `/api/v1` Hono mount, OpenAPI 3.1, `/llms.txt`, read-only `/mcp`, JSON-LD, sitemap, robots; rate limits; verify SSR agent readability.

### Milestone D — Accounts & writes (implemented 2026-12-16; Gate A met)

Status (2026-12-16): **implemented and verified live.** Gate A is met via mitmproxy capture from the Android emulator plus direct/live BFF verification with test accounts (protocol details in `docs/upstream-api.md`; capture artifacts with tokens/PII are kept out of the repo). `src/lib/capabilities.ts` flags are enabled with official links for account deletion/payments; `/{locale}/account` now hosts the real auth panel and account dashboard, and `/{locale}/post` / `/{locale}/post/$adId` host the posting wizard. D1 database `reklama55-accounts` (`binding DB`), `migrations/0001_account_sessions.sql`, `AUTH_RATE_LIMITER` and the narrow upload allowlist are wired in `wrangler.jsonc`, proxy and client. Note upstream limitations: title edits are ignored on update (UI locks title), empty optional profile fields do not clear values, and tiny/invalid images are rejected by upload.

- [x] **D1 Protocol capture + docs:** captured/verified W1–W5 requests, payloads, statuses and errors with test accounts; Gate A section in `docs/upstream-api.md`; proxy restricted to GET/POST + exact upload POST with 10 MB body cap; W1–W5 all GO.
- [x] **D2 Session BFF:** D1 `sessions` migration, hashed session ids, AES-GCM encrypted upstream tokens (optional `SESSION_ENCRYPTION_KEY` or derived key), `__Host-r5_session` HttpOnly Secure SameSite=Lax cookie, origin + `x-r5-csrf` checks, `AUTH_RATE_LIMITER` fail-closed scopes, `/api/v1/account/*` routes/UI for login/register/forgot/resend/logout/me, upstream 401 clearing, no-store, security + session-flow tests.
- [x] **D3 Favorites/saved searches sync:** BFF upstream integration; login merge (push local-only, pull account-only) with canonical dedupe; optimistic SaveButton/SaveSearchButton and account saved panel with rollback + invalidation; saved search canonicalization helpers and tests.
- [x] **D4 Messaging:** inbox received/posted tabs with unread counts, thread view, reply, mark read, delete with confirm, contract-safe HTML stripping/attachment allowlist, refetch on focus/refresh, loading/error/empty states.
- [x] **D5 My ads + posting:** my-ads list/pagination/status/stats, delete confirm; dynamic category-driven posting wizard (`GetPlaceAdForm` normalized schema incl. brand → model dependency, chips/combobox/number/city-municipality cascade), client-side + server validation, photo upload (JPEG/PNG/WebP ≤6 MB magic-byte checks), preview/reorder/main image/remove, local draft autosave/restore/clear, preview + explicit publish confirmation, double-submit guard, edit prefill with locked title + delete; profile edit and password change.
- [x] **D6 Account QA:** live checks against real upstream with test account (login/session/cookie flags, CSRF rejection, rate limits fail-closed, favorites/saved-search round-trips, messages endpoint shapes, upload/create/edit/delete + validation errors, profile update, wrong-old-password + password rotation, logout); browser UI flow at 1440/375/320 (account dashboard, saved sync add/remove, post wizard, edit, delete, draft restore, mobile overflow 0, header overlap 0); structured logs audited for no tokens/passwords; docs/security/runbook updated.

### Milestone E — Hardening & launch (in progress)

- [x] **E1 UI/a11y/perf pass** across home, search, rows, filters, ad page, saved/compare, account, agent; run web-design-guidelines checklist; fix findings; check 320/375/768/1440 widths. — **Done (2026-12-16):** browser QA pass over all pages at 1440/375/320 widths (0 console errors; fixes committed), visual-enrichment slice live-smoked plus 768px no-overflow check on home/search/ad, independent reviewer audit of the visual/navigation/discovery diff with all 7 findings fixed (price-context stratified sampling, brand-hub fail-closed guard + lightweight loader, JSON-LD parity, suggestion dismissal, punctuation suggestions, price-context currency toggle).
- [x] **E2 SEO/security/observability:** metadata/canonical/hreflang/JSON-LD/sitemap; CSP/security headers; rate limits; structured logs; error reporting. — **Done:** see `docs/security.md`; CSP currently allows `'unsafe-inline'` scripts/styles (inline hydration + JSON-LD/React style); per-request nonce/hash migration noted as future hardening.
- [ ] **E3 Final verification + deploy:** `bun run check`, `bun test`, `bun run build`; live checks; deploy when asked; update README/docs/AGENTS. — **Non-deploy verification done (check/test/build/live); production deploy pending explicit user request.**

---

## 5. Open items (status 2026-12-16)

- **Multi-value filters — resolved:** upstream ignores repeated/comma-separated values for `multiple=1` controls; UI degrades multi-select controls to single-select (safe, no misleading multi-choice).
- **Parent-category filter behaviour — resolved:** no composite parent schemas are synthesized; child drill-down only.
- **Filter schema labels — resolved:** `GetSearchProperties` "no parameters" (errorCode 1) / 404 responses are treated as empty schemas and cached (including empty); unknown `searchControlType`/`isNumber` variants fall back safely.
- **Production container cold start after idle — open:** container stayed active during initial probes; first-request latency once it sleeps is still unmeasured. Tune the 2-minute timeout / client proxy timeout if needed.
- **Reklama5 test account for Gate A — resolved (2026-12-16):** test accounts verified capture and live BFF flows; protocol documented in `docs/upstream-api.md`. Capture artifacts with credentials/tokens stay outside the repository.
- **Price context on ad pages — implemented (2026-12-16):** `src/lib/price-context.ts`, `src/server/services/price-context.server.ts`, `src/server/price-context.functions.ts`, `src/components/PriceContextCard.tsx`; tiered comparables (brand+model → brand → category) from price-sorted EUR searches sampled across first/middle/last pages (bounded 3 pages per tier, evenly capped at 60 prices so median/max are not biased by the cheapest page), cached 1h, minimum sample 4, ±10% position band, disclosed caveat; card honors the €/MKD display toggle. Sidebar card loads via TanStack Query.
- **Category hub SEO pages (`/{locale}/c/{categorySlug}`) — implemented:** all 15 curated categories with children, listings, related hubs, canonical/hreflang, BreadcrumbList + CollectionPage/ItemList JSON-LD and sitemap entries.
- **Brand hubs (`/{locale}/b/{brandSlug}`) — implemented:** 74 live-verified seed brands across cars (30), phones (13), laptops (8), tablets (8), TVs (7), cameras (8); brand logo hero, model chips (cars via `f32` parent values), 12-item listing grid, related brands, JSON-LD, sitemap entries; search suggestions deep-link into category + brand filter.
- **WebMCP evals — not run:** `docs/webmcp/evals.json` (14 cases) is ready but no LLM provider key is configured; run later if a key is available.
- **Deploy (E3) — open:** QA/a11y pass (E1) is complete; production deploy only on explicit request.

---

## 6. Visual enrichment, browse rail and discovery (implemented 2026-12-16)

- [x] **V1 Category illustrations:** expanded in the 2026-12-16 iconography pass (section 7) — `CategoryVisual`/`CategoryVisualTile` + generated manifest covering all 1,440 taxonomy nodes with 382 unique level-1/2 SVG glyphs in `public/illustrations/categories/`, 99 custom subject glyphs in `public/illustrations/subjects/` (71 base + 28 value-aware subjects), and 9 redesigned body silhouettes in `public/illustrations/body-types/`; no Lucide fallback; strict SVG constraints validated by `test/visual-assets.test.ts`.
- [x] **V2 Brand marks:** `BrandLogo` + `src/lib/brand-logos.ts` alias registry and monochrome Simple Icons SVG subset in `public/logos/brands/` (83 assets, CC0 notice in `THIRD_PARTY_NOTICES.md`, CSS mask tint, monogram fallback, no runtime fetching).
- [x] **V3 Compact home tiles + all categories:** 5-column compact tile grid with all 15 curated categories using `CategoryVisual`; `AllCategoriesGrid` disclosure for the remaining 11 top-level categories.
- [x] **V4 BrowseRail + hero filters:** top-row `BrowseRail` on search (sibling/child category tiles, parent “All” tile), removes subcategory chip list from `FilterForm`/mobile strip while keeping picker and filter hints; `src/lib/filter-heroes.ts` hero configs for 18 category IDs (cars body/brand/fuel, motorcycles, real estate, phones, computers, TVs, cameras, fashion type+swatches, bicycles, jobs) with `toggleSelectFilterState` URL toggles and brand logo rows; no invented counts.
- [x] **V5 Listing facts & cues:** `src/lib/listing-facts.ts` price-per-m² (parse area, property categories, format), negotiable `HandCoins` icon, “Ново денес / New today” chip; AdPage video badge, price/m² line, source-report link, and existing price-context card + safety notes.
- [x] **V6 Local discovery & display currency:** `recentlyViewed` (cap 12) and `displayCurrency` in local-store with sanitize/merge; `RecentlyViewedTracker`, `RecentSearchRecorder`, `RecentActivity` on home (clear actions); `CurrencyToggle` in header/mobile menu and `formatPriceInCurrency` (pegged 61.5, `≈` converted marker) applied across rows/cards/ad/saved/compare.
- [x] **V7 Category + brand hubs & sitemap:** curated category hubs `/{locale}/c/{slug}`; brand hubs `src/lib/brand-hubs.ts` + `src/features/categories/BrandHubPage.tsx` + `src/routes/$locale.b.$slug.tsx` with 74 verified seeds; breadcrumbs/canonical/hreflang/JSON-LD; sitemap includes hub and brand URL pairs.
- [x] **V8 Search suggestions & recovery:** pure `src/lib/search-suggestions.ts` (categories/brands/cities, max 9), accessible search-strip combobox with keyboard navigation and logo/icon suggestions; `SearchEmpty` optional `state` recovery chips wired in `SearchPage`.
- [x] **V9 Verification:** `bun run check`, `bun test` (338 tests across 32 files), `bun run build` (94 precache URLs) pass; independent review findings fixed (price-context stratified sampling, brand-hub fail-closed filter guard + lightweight loader, visible-list JSON-LD parity, suggestion panel dismissal, punctuation-only suggestions, price-context card currency toggle); live smoke on local dev: home, car search with hero filters, brand row URL toggle (`?cat=24&f31=84`), €/MKD toggle `≈` marker, category/brand hubs 200, unknown brand 404, static illustration/logo assets 200, sitemap includes hubs.
- [x] **V10 Brand hero row + sidebar dropdown audit (2026-12-16):** brand hero filters render as scroll-snap chip rows with leading „Сите“, `BrandLogo` marks/monograms, schema-rank order, selected-chip auto-scroll, and an inline heading search trigger that filters chips in place (no popover/grid); `normalizeFilterSchema` now uses wrapped chips for ≤12 options and searchable comboboxes for 13+ (so motorcycle type, phone RAM, tablet screen, laptop manufacturer, short fashion sizes become wrapped chips, while car models/brands and long specs stay searchable comboboxes).
- [x] **V11 Editorial ordering priors (2026-12-16):** static relevance ordering across all surfaces (`src/lib/ordering.ts`, `src/lib/ordering-priors.ts`): curated top-level order everywhere (home order incl. „Останато“ last), curated level-2 family order for all top-level branches + low-priority „other/parts/accessories/equipment“ demotion for deeper levels, tree pre-order category picker/index, curated filter-control priority & primary grouping for 23 rich categories, semantic option orders for closed sets (fuel/body/moto type/gearbox/condition/furnishing/heating/home/apartment/land/bike types/colours/emission), editorial popular brand tiers (cars, motorcycles, phones, tablets, TVs, cameras, laptops) followed by alphabetical for brands while numeric/size/model lists keep upstream order, "other/not important" demoted, suggestions keep match score then curated order, and `/api/v1/taxonomy/categories` + MCP `list_categories` share the prior order. No counts/facet claims, no personalization, no extra upstream calls.
- **Notes:** new illustration/logo assets are not added to the service-worker precache (only shell/assets/icons are precached); they load on demand. Semantic hero filter options always come from the live schema; categories with empty schemas show category tiles only. `STORAGE_VERSION` stays 1 because the new local-store fields are additive and sanitized with defaults.

---

## 7. Full custom content iconography (implemented 2026-12-16)

- [x] **C1 Family & full taxonomy coverage:** one custom ink+tone SVG family for all content iconography, no Lucide/emoji mixing. `src/lib/category-icon-map.ts` (generated from the 2026-12-16 live `GetCategories` snapshot of 1,440 nodes: 26 L1 / 356 L2 / 863 L3 / 195 L4) maps every category ID to a same-family glyph: 382 unique level-1/2 SVGs (`CATEGORY_PRIMARY_SLUGS`, one per browsable root/subcategory in `public/illustrations/categories/`), level-3/4 inherited from the closest L1/L2 ancestor with reviewed semantic overrides (22 book-related subcategories → `books`), unknown IDs via keyword rules/`other.svg`. Family rules: 64×64 viewBox, ink `#101417` + white/butter/sky/mint/coral/peach/lilac palette, bold 2.5 outlines/strokes, <4 KB, no text/gradients/filters/rasters.
- [x] **C2 Pilot → vector pipeline → hand-authored scale-up:** imagegen concept contact sheets were generated for the pilot (vehicles sibling row + body types) and 5 category sheets (96 icons total: vehicles, property, home, fashion/phones/computers/TV) and traced to clean 64px palette-snapped SVGs with a VTracer pipeline (all <4 KB); the image provider then hit its Token Plan usage limit, so per decision the remaining 286 category icons and 63 subject glyphs were authored directly as custom vector SVGs in parallel batches against the same rules. 8 extra subject glyphs (`search`, `resolution`, `person`, `education`, `license`, `languages`, `laptop`, `all-categories`) were hand-authored to cover all filter/control concepts.
- [x] **C3 Subject glyph system & renderers:** `SubjectVisual` + `src/lib/subject-icons.ts` (**99 slugs** in `public/illustrations/subjects/`): 35 core filter/spec subjects, 5 extra fuel variants, 8 motorcycle types, 7 home types, 3 property conditions, 3 land types, 2 bike types, 8 extras, plus 28 value-aware subjects (gearbox manual/auto, drivetrain, doors, wheel, weight, lift, balcony, document, dimensions, volume, energy-class, gpu, battery, panel-type, network, size, material, movement, age, employment, experience, remote, schedule, condition-new, hours, paw, lens). `FilterIcon`/`FilterIconChip`/`FilterIconTile` render subject glyphs via `filterIconFor` (no Lucide fallback); rules ordered so technical tokens win over generic model/size/type, key override `f185` → `screen`, plus resolution and job-filter mappings. `SpecTiles`/`SpecGrid`/`ComparePage` map `SpecIconName` → `SPEC_SUBJECT`; `FilterForm` core fields use `search`/`map-pin`/`price` subjects.
- [x] **C4 Category surface migration:** removed `CategoryIcon` (Lucide) and migrated every category surface to `CategoryVisual`/`CategoryVisualTile`: home tiles, AllCategoriesGrid, BrowseRail sibling/child tiles + parent `all-categories` tile, CategoryPicker trigger/listbox, SearchStrip suggestions, SearchPage category chip/breadcrumb, category & brand hubs, `ListingRow`, `AdCard`, `AdPage`, saved ads/searches and footer category links. `search-suggestions.ts` drops the legacy icon name and carries tone only.
- [x] **C5 Body types & hero option glyphs:** all 9 car body silhouettes redesigned for unmistakable proportions (short single-window city car, 5-door hatchback, three-box sedan with trunk deck, long-roof estate, one-box minivan, high-clearance SUV with roof rails, open-top convertible, low fastback coupe, Other with question-mark cutout); viewBox 0 0 96 56, rendered 48×28 in chips. `fuelSubjectIcon` + `heroOptionIcon` (`src/lib/filter-heroes.ts`) attach subject glyphs to fuel, motorcycle type, home type, condition, apartment type, land type and bike type options; `BrowseRail` renders icon-bearing chips with butter active state, keeps brand rows on `BrandLogo` ink state and unmapped option rows as text chips.
- [x] **C6 Asset & mapping tests:** `test/visual-assets.test.ts` enforces exact directory coverage (382 categories, 99 subjects, 9 body types), manifest count (1,440) and primary slug uniqueness, palette/viewBox/size/forbidden-markup rules, subject image rendering in spec tiles, and filter-subject mappings; updated home/browse-rail/search-strip/search-suggestions/filter-heroes tests.
- [x] **C9 Value-aware badge system (2026-12-16):** `src/lib/spec-visuals.ts` adds category-family profiles, truthful parsers (floor stacks, room/seat/bath tallies, storage/inches/storage frames, condition/land/home glyphs, material swatches) and brand/model/property/land identity extraction; `SpecPills.tsx` now renders `SpecIdentityLine`, `SpecTiles` (row/compact/passport/large variants, wrapping, `+N` visual passport) and `SpecGrid`; `ListingRow`, `AdCard`, `AdPage` specs and `ComparePage` share the renderers; `AdStamps.tsx` adds price tag variants and distinct status stamps with computed discounts; `RowEnrichmentProvider` + `ResultCard` lazily enrich every visible card on search, home, hubs and related sections; `test/spec-visuals.test.ts`, row-component and listing-fact tests cover the system.
- [x] **C7 Docs:** updated `docs/design.md`, `docs/spec.md`, `docs/upstream-api.md` (live taxonomy counts), `docs/plan.md`, `AGENTS.md`, `README.md`.
- [x] **C8 Verification (2026-12-16):** `bun test` — 348 pass, 0 fail across 33 files (includes `test/visual-assets.test.ts`: 5 tests / 11,569 assertions validating exact directory coverage of 382 categories + 71 subjects + 9 body types, manifest count 1,440, palette/viewBox/size/forbidden-markup rules, and filter-subject mappings); `bun run typecheck` and `bun run build` (92 precache URLs) pass; our 31 touched TS/TSX files pass `oxfmt --check` and lint (the repo-wide `bun run check` format/lint steps were temporarily red only on another concurrent session's account-sync WIP files, not this slice). Live dev smoke at 1440px and 375px: home tiles, cars search (category row, redesigned body silhouettes, brand row, custom fuel chips, hero label tiles, spec pills), houses search (home type/condition glyph chips), motorcycles search (type glyph chips), category hub `/mk/c/vozila`; no illustration 404s or console errors after assets copied.
