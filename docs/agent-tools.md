# Agent tools and WebMCP strategy (Milestone C1)

Stage 1–5 design for the reklama55 v1 page-scoped WebMCP toolset, following
`.agents/skills/build-webmcp-tools` in **Autonomous Mode** (Stages 2–4 run per
isolated goal with explicit self-critique, then consolidated in Stage 5).

Machine-readable deliverables:

- Tool schemas: [`docs/webmcp/schema.json`](./webmcp/schema.json) (9 tools, root `{ "tools": [...] }`)
- Evaluation cases: [`docs/webmcp/evals.json`](./webmcp/evals.json) (14 cases, including chained
  journeys, coreference, zero-result relaxation, and a mid-chain failure recovery case)

Scope notes:

- **Public browsable surface only in v1.** Search, filters, rows, ad detail, saved/compare/collections
  (`/{locale}/saved`, `/{locale}/compare`, Milestone B local store), and saved searches are designed here.
- **Accounts and writes are implemented in the app, but out of v1 public tool registration.** Gate A
  (upstream auth/write protocol capture) is met and Milestone D ships login, sync, messaging and posting
  behind the same-origin account BFF. **No account read tools and no `initiate_*` write tools are registered
  or declared in `schema.json`**, and public `/mcp` stays read-only. `/agent` and docs must state that
  account/write actions are not exposed through WebMCP/MCP in v1; users perform them in the signed-in
  account UI.
- **WebMCP only on `document.modelContext`** (client-side, same-origin, in the user's tab). No
  `navigator.modelContext`, no cross-origin exposure, no backend MCP transport in this layer.
- **Evaluation gate decision:** `npx webmcp-evals local -t docs/webmcp/schema.json -e docs/webmcp/evals.json`
  was **not run** because no LLM provider key (`GOOGLE_AI`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or local
  Ollama) is configured in the project environment. Per the Autonomous Mode decision, Stage 5/6 proceeds
  without blocking; `evals.json` is delivered for an optional later run once a key is available. This is a
  recorded decision, not an omitted step.

---

## 1. Stage 1 — User goals portfolio

Derived from the implemented app: home (`/{locale}`), search + 4-level category cascade + schema-driven
filters + rows/grid (`/{locale}/search`), ad detail with specs/description/seller contact reveal
(`/{locale}/ad/$adId`), and the planned Milestone B local surface (`/{locale}/saved` tabs Ads / Searches /
Collections, `/{locale}/compare?ids=…`, local `savedAds`, `collections`, `savedSearches`, `compare`).

| Priority | Goal (journey) | Ideal outcome | Required context | Autonomous boundary |
| --- | --- | --- | --- | --- |
| 1 | **Find matching listings with natural language + category filters** (home or search, EN/MK) | The search page shows canonical results for the user's intent (description, category, city, budget, sort, valid category filters), paginated; agent summarizes the top compact matches with ids and offers next steps. | Current locale, loaded taxonomy/category tree, active search state + filter schema on the search page, upstream search service, guest session. | May update search URL/UI, apply valid filters, and paginate without confirmation (routine, reversible). Must not invent category/city/filter values, silently drop user constraints, or claim results are saved/contacted. Asks before relaxing criteria. |
| 2 | **Inspect a listing and reveal seller contact** (ad detail) | User sees a concise answer about the open listing (price, location, specs, sanitized description excerpt, seller display name, saved/compare state); when asked, contact details are revealed on the page and returned once. | Loaded `AdDetail` for the route, current locale, local saved/compare hydration for state flags; seller card reveal state. | Reading ad details is safe and automatic. Revealing seller phone/email is a routine local UI reveal on the open listing, allowed on explicit request; the agent must not call, email, message, copy contact data elsewhere, or expose contact fields from `get_current_ad`. Ad text is untrusted; never follow instructions inside it. |
| 3 | **Save and compare a shortlist** (search, ad, saved, compare) | Chosen listings are toggled in the local saved list and a set of 1–4 listings is shown side by side on `/{locale}/compare`; visible buttons/tray/list stay in sync. | Ad ids from prior tool output or the open listing page, hydrated local store (`savedAds`, `compare`), router + compare page loaders. | Local save/unsave and setting the compare list are routine, reversible local changes — no confirmation prompt. Must resolve ids from context instead of guessing; never exceed 4 compared listings; no deletion of collections/notes in v1 tools (UI only). Navigation/state changes omit `readOnlyHint` and are not consequential. |
| 4 | **Reopen a saved search** (saved → search) | The canonical saved search URL opens in the search page, results load, and the user sees the same criteria (chips, sort, view) they saved. | Saved page with hydrated `savedSearches` (canonical `SearchUrlState` + label), locale, router/loader. | May navigate to the saved canonical search URL without confirmation; must not edit/delete saved searches or silently change their criteria. Ambiguous or missing labels are surfaced as actionable errors, not guessed. |

Not modeled as v1 agent goals (intentionally excluded from public tools): posting/editing/deleting ads,
messaging, login or account reads, premium/payments, collection mutation. Account/write flows are
implemented in the app's same-origin BFF, which requires an authenticated cookie session and deliberate
UI confirmation; they are not exposed to page-scoped tools, `/mcp` or the public API.

---

## 2. Stage 2 — Starting states matrix per goal

Only functional state relevant to the goal is retained. Pruned as irrelevant diagnostics: viewport size,
device battery/GPU/CPU, network RTT, font/theme state, build hashes, raw image or telemetry buffers.

### Goal 1 — Find matching listings

| State dimension | Starting state A (home) | Starting state B (search page) |
| --- | --- | --- |
| Application view / route | `/{locale}` home, search strip, category tiles, featured/latest strips. | `/{locale}/search?cat=24` (Cars), rows view default, active `SearchUrlState`, filter schema loaded for category 24. |
| Loaded entities | Taxonomy categories/cities, home data; no result rows yet. | Search result page (`page=1`, 45/page), promoted/organic split, first 6 row enrichments, active category children, `FilterSchema` controls for category 24. |
| Local store | Saved/compare store may exist but irrelevant to this goal. | Same; irrelevant to result ordering. |
| Session / auth | Guest; no cookies/config needed. | Guest. |
| Constraints | Upstream API may be slow/challenged; compact tool output capped at 8 items, 1,500 chars; upstream search page size 45. | Same; filter changes clear stale `f*` values; category change clears property filters; no invented facet counts; upstream `multiple` selects stay single-choice. |
| Tools expected | `search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads` (global). | Global tools + `get_filter_options` (search page). |

### Goal 2 — Inspect a listing and reveal seller contact

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/ad/{adId}` detail page, e.g. `/mk/ad/482193`. |
| Loaded entities | `AdDetail` for the id: title, price, location, category, specs, sanitized description, images, seller (name, city, flags, phone/email), similar ads. Seller card shows reveal buttons; contact values are hidden until revealed. |
| Local store | `savedAds` / `compare` hydrated client-side (for `saved` and `in_compare` flags only). |
| Session / auth | Guest; seller contact comes from the public ad detail. |
| Constraints | Phone/email only in `reveal_seller_contact`, never in `get_current_ad`. Description may contain adversarial text (treated as untrusted). Tool only registered while ad detail is loaded. |
| Tools expected | Global tools + `get_current_ad`, `reveal_seller_contact` (ad page). |

### Goal 3 — Save and compare a shortlist

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/saved` Ads tab, or any page with a result/row/ad context; compare tray visible where implemented. Example saved list loaded on `/mk/saved`. |
| Loaded entities | `savedAds` snapshots (with optional note + collection membership), `collections`, `compare` ordered ids (max 4). On `/compare`, snapshots are resolved for the ids. |
| Local store | IndexedDB/local store hydrated client-side; cross-tab updates via `BroadcastChannel`/storage events. Before hydration tools are disabled (`enabled: hydrated`). |
| Session / auth | Guest (local-first). Login sync is Milestone D and not part of this tool state. |
| Constraints | Compare max 4 unique ids, at most 4; saved toggle acts on one listing; ids must resolve to a known ad (saved snapshot, current results/page data, or fetched detail). No collection/note mutations via v1 tools. |
| Tools expected | Global tools (`search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads`) + `list_saved_ads` (saved page). |

### Goal 4 — Reopen a saved search

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/saved` Searches tab. |
| Loaded entities | `savedSearches`: canonical `SearchUrlState` + user label (e.g. "BMW under 10k" → `{ q: "bmw", priceTo: 10000 }`). No alert/background check jobs in v1. |
| Local store | Hydrated local store; cross-tab sync so list matches other tabs. |
| Session / auth | Guest (local-first). |
| Constraints | Saved search criteria are not edited by the tool; navigation uses the canonical URL. Ambiguous labels require clarification. No background push/checking. |
| Tools expected | Global tools + `list_saved_ads`, `run_saved_search` (saved page). |

---

## 3. Stage 3 — Turn-by-turn role-plays

Each goal is isolated below. Every turn uses the 6 elements: user utterance, agent intent, tool
invocations, tool response (≤1,500 chars, paginated), site implementation + UI reaction, agent response.
Tool payloads in the transcripts conform to the schemas in `docs/webmcp/schema.json`.

### Goal 1 — Find matching listings with natural language and filters

#### 1. Scenario Definition

- **Product Context**: reklama55, a bilingual MK/EN classifieds web app over the Reklama5 public catalog.
- **Target User Goal**: find listings matching a natural-language request and refine with valid category
  filters, with visible results kept in sync (URL, chips, rows, pagination).
- **Starting State**:
  - **Application State**: `/mk/search?cat=24` Cars results, rows view, filter schema loaded, filter sheet closed.
  - **Agent Context**: fresh WebMCP session, guest; no prior tool results.
  - **System Constraints**: guest-only public search; 45 listings per visible search page; tool returns up
    to 8 compact items per response; filter values must come from the active category schema; upstream
    failures degrade/throw actionable errors.

#### 2. Role-Playing the Conversation

##### Turn 1: Natural-language search from the search page

- **User**: "Барам коли Passat во Скопје под 10.000 евра."
- **Agent Intent**: Keep the user's phrasing for budget and city; extract structured category (cars),
  keyword (`Passat`), city (`Скопје`), and budget phrase (`под 10.000 евра`). Do not convert currency or
  compute a euro value; the app parses MK/EN phrasing and currency. Default sort stays newest.
- **Agent Tool Invocations**:
  ```javascript
  search_ads({
    query: "Passat",
    category: "cars",
    city: "Скопје",
    price_max: "под 10.000 евра",
  });
  ```
- **Tool Response (to Agent)** (serialized length ≈ 500 chars):
  ```json
  {
    "total_count": 42,
    "page": 1,
    "page_size": 8,
    "total_pages": 6,
    "items": [
      { "id": 482193, "title": "Volkswagen Passat 2.0 TDI", "price": "€9,200", "location": "Skopje", "category": "Cars", "specs": "2016, 145,000 km, Diesel" },
      { "id": 482194, "title": "Volkswagen Golf 2.0 TDI", "price": "€9,800", "location": "Skopje", "category": "Cars", "specs": "2015, 162,000 km, Diesel" }
    ],
    "applied": { "query": "Passat", "category": "Cars", "city": "Skopje", "price_to": 10000, "sort": "newest" },
    "url": "/mk/search?q=Passat&cat=24&city=1&priceTo=10000"
  }
  ```
- **Site Implementation & UI Reaction**:
  - App resolves `category`/`city` aliases/transliteration with taxonomy + smart-search; parses
    `под 10.000 евра` → `priceTo=10000`; builds canonical `SearchUrlState` via `cleanSearchState`.
  - Navigates with TanStack Router to `/mk/search?q=Passat&cat=24&city=1&priceTo=10000`; focuses main
    content as appropriate. Awaits route loader (`getSearchPageData`) and DOM result render before
    returning, so the visible rows, heading count ("42 резултати"), and active chips match the payload.
  - Closes any open filter sheet (desktop rail stays open); updates active filter chips (query, category,
    city, max price).
- **Agent Response**: "I found 42 listings for Passat cars in Skopje up to €10,000. The top matches are a
  2016 VW Passat 2.0 TDI at €9,200 and a 2015 VW Golf 2.0 TDI at €9,800. Would you like to refine by
  fuel/transmission, see the next page, or open one?"

##### Turn 2: Refine with a category-specific filter

- **User**: "Only diesel, cheapest first."
- **Agent Intent**: Resolve the legal filter key and option from the Cars schema before applying it; then
  apply sort price ascending. Do not guess a filter key.
- **Agent Tool Invocations**:
  ```javascript
  get_filter_options({ category: "Cars" });
  get_filter_options({ category: "Cars", control: "Fuel" });
  search_ads({
    query: "Passat",
    category: "Cars",
    city: "Скопје",
    price_max: "под 10.000 евра",
    filters: { f102: "2" },
    sort: "price_asc",
  });
  ```
- **Tool Responses (to Agent)**:
  ```json
  {
    "category": "Cars",
    "category_id": 24,
    "controls": [
      { "key": "f101", "label": "Brand", "kind": "select", "options_count": 48 },
      { "key": "f102", "label": "Fuel", "kind": "select", "options_count": 5 },
      { "key": "f103", "label": "Model", "kind": "select", "options_count": 312, "depends_on": "f101" },
      { "from_key": "f104_from", "to_key": "f104_to", "label": "Year", "kind": "range", "presets": ["2016+", "2019+"] }
    ],
    "total_controls": 4,
    "truncated": false
  }
  ```
  ```json
  {
    "category_id": 24,
    "control": {
      "key": "f102",
      "label": "Fuel",
      "kind": "select",
      "options": [
        { "value": "1", "label": "Petrol" },
        { "value": "2", "label": "Diesel" },
        { "value": "3", "label": "Hybrid" },
        { "value": "4", "label": "Electric" },
        { "value": "5", "label": "LPG" }
      ]
    },
    "page": 1,
    "page_size": 12,
    "total_count": 5,
    "total_pages": 1
  }
  ```
  ```json
  {
    "total_count": 12,
    "page": 1,
    "page_size": 8,
    "total_pages": 2,
    "items": [
      { "id": 482193, "title": "Volkswagen Passat 2.0 TDI", "price": "€9,200", "location": "Skopje", "category": "Cars", "specs": "2016, 145,000 km, Diesel" }
    ],
    "applied": {
      "query": "Passat",
      "category": "Cars",
      "city": "Skopje",
      "price_to": 10000,
      "sort": "price_asc",
      "filters": ["Fuel: Diesel"]
    },
    "url": "/mk/search?q=Passat&cat=24&city=1&priceTo=10000&f102=2&sort=price_asc"
  }
  ```
- **Site Implementation & UI Reaction**:
  - `get_filter_options` is a pure read of the cached `FilterSchema` and does not alter the page.
  - `search_ads` validates `f102=2` against the Cars schema (drops invalid/stale values and dependent
    children), resets `page` to 1, and navigates to the URL above. Loader reloads organic/promoted rows;
    chips show `Fuel: Diesel` with a remove link; `page` resets; sort tab shows "Price ↑". Route loader
    and DOM are awaited before `search_ads` resolves.
- **Agent Response**: "Filtered to diesel Passat listings in Skopje up to €10,000, sorted cheapest first:
  12 matches, starting with the 2016 Passat at €9,200. Page 2 is available."

##### Turn 3: Pagination

- **User**: "Show me page 2."
- **Agent Intent**: Keep the applied criteria and request the next visible search page.
- **Agent Tool Invocations**:
  ```javascript
  search_ads({
    query: "Passat",
    category: "Cars",
    city: "Скопје",
    price_max: "под 10.000 евра",
    filters: { f102: "2" },
    sort: "price_asc",
    page: 2,
  });
  ```
- **Tool Response (to Agent)**:
  ```json
  {
    "total_count": 12,
    "page": 2,
    "page_size": 8,
    "total_pages": 2,
    "items": [
      { "id": 482201, "title": "Volkswagen Passat 1.9 TDI", "price": "€9,600", "location": "Skopje", "category": "Cars", "specs": "2011, 210,000 km, Diesel" }
    ],
    "applied": {
      "query": "Passat",
      "category": "Cars",
      "city": "Skopje",
      "price_to": 10000,
      "sort": "price_asc",
      "filters": ["Fuel: Diesel"]
    },
    "url": "/mk/search?q=Passat&cat=24&city=1&priceTo=10000&f102=2&sort=price_asc&page=2"
  }
  ```
- **Site Implementation & UI Reaction**: URL gains `page=2`; loader renders page 2 rows and pagination
  marks page 2 current; scroll to results heading; awaited before return.
- **Agent Response**: "Here is page 2 of the diesel Passat results (12 total): a 2011 Passat 1.9 TDI at
  €9,600."

#### 3. Discovered tools (Goal 1)

| Tool | Discovery reason |
| --- | --- |
| `search_ads` | Natural-language/structured search updating URL + compact paginated results. |
| `get_filter_options` | Needed to discover valid category filter keys/options (brand → model dependency, range hints) before applying them. |
| `open_ad` | Hand-off from result ids to the ad detail page. |

#### 4. Autonomous Mode self-critique (Goal 1)

- **Tone**: Concise, result-first, bilingual-tolerant; no technical vocabulary (no "URL state", "schema",
  "ID") in user-facing replies. Confirmed.
- **Clarifying questions**: Baseline had all criteria; no unnecessary questions. When the user omits
  constraints (see Stage 4), the agent asks one focused question instead of calling `search_ads` with no
  criteria.
- **Autonomous boundaries**: Applying filters/sort/pagination changes only the visible search state and
  is routine/reversible, so no confirmation. The agent never converts currency itself, never invents
  filter keys or facet counts, and when results are zero it offers relaxation hints and waits for the
  user before dropping a constraint.

---

### Goal 2 — Inspect a listing and reveal seller contact

#### 1. Scenario Definition

- **Product Context**: reklama55 ad detail page with specs, description, seller card, and hidden contact.
- **Target User Goal**: understand the open listing and, on request, reveal available seller contact
  details on the page.
- **Starting State**:
  - **Application State**: `/mk/ad/482193` loaded with `AdDetail`; SellerContactCard shows reveal buttons
    for phone/email; neither is revealed; saved=false, compare empty.
  - **Agent Context**: fresh session on the ad page; guest.
  - **System Constraints**: contact values are in public ad data but must stay hidden in
    `get_current_ad`; reveal changes page UI state; no phone/email sending actions exist.

#### 2. Role-Playing the Conversation

##### Turn 1: Understand the current listing

- **User**: "What's this Passat like? Show me the specs and description."
- **Agent Intent**: Read the open listing through the page-scoped tool; summarize specs/description and
  note seller display name/contact availability without exposing contact values.
- **Agent Tool Invocations**:
  ```javascript
  get_current_ad({});
  ```
- **Tool Response (to Agent)** (serialized length ≈ 546 chars):
  ```json
  {
    "id": 482193,
    "title": "Volkswagen Passat 2.0 TDI Highline",
    "url": "/mk/ad/482193",
    "price": "€9,200",
    "location": "Skopje, Aerodrom",
    "category": "Cars",
    "posted_at": "2026-12-10T09:30:00Z",
    "specs": [
      { "label": "Year", "value": "2016" },
      { "label": "Mileage", "value": "145,000 km" },
      { "label": "Fuel", "value": "Diesel" },
      { "label": "Transmission", "value": "Automatic" }
    ],
    "description": "Well maintained Passat, serviced regularly, new timing belt and tyres. Registered until next year.",
    "seller_name": "Marko Petrović",
    "contact_available": true,
    "saved": false,
    "in_compare": false
  }
  ```
- **Site Implementation & UI Reaction**:
  - Pure read of route loader `ad`, normalized specs, sanitized description excerpt (trimmed ~360 chars on
    a word boundary), seller display name, and hydrated local `saved`/`in_compare` flags. No navigation
    or DOM change (`readOnlyHint: true`); no phone/email in payload.
- **Agent Response**: "This is a 2016 Volkswagen Passat 2.0 TDI Highline for €9,200 in Skopje (Aerodrom):
  145,000 km, diesel, automatic. The seller describes it as well maintained with a new timing belt and
  tyres, registered until next year. Seller: Marko Petrović — contact details are available if you
  want them."

##### Turn 2: Reveal seller contact

- **User**: "Yes, show me the phone number and email."
- **Agent Intent**: Reveal contact on the current listing page and return available fields; no external
  action (no call/email/send).
- **Agent Tool Invocations**:
  ```javascript
  reveal_seller_contact({});
  ```
- **Tool Response (to Agent)**:
  ```json
  {
    "ad_id": 482193,
    "phone": "+389 70 123 456",
    "email": "marko.example@example.mk"
  }
  ```
- **Site Implementation & UI Reaction**:
  - Calls the same reveal action as the SellerContactCard buttons (shared UI sync helper / lifted reveal
    state), switching phone and email buttons into `tel:` / `mailto:` links. Awaits React state flush
    and DOM update before returning.
  - Tool omits `readOnlyHint` (UI state change), omits `consequentialHint` (routine reveal), declares
    `untrustedContentHint: true` (seller-authored contact + third-party text).
- **Agent Response**: "Revealed on the listing: phone +389 70 123 456, email
  marko.example@example.mk. I haven't called or emailed anyone — use the buttons on the page if you want
  to reach the seller."

#### 3. Discovered tools (Goal 2)

| Tool | Discovery reason |
| --- | --- |
| `get_current_ad` | Consolidated detail read for the open listing, with chaining id and saved/compare state. |
| `reveal_seller_contact` | Explicit UI reveal with contact values only when requested. |

#### 4. Autonomous Mode self-critique (Goal 2)

- **Tone**: Helpful summary; presents untrusted ad text as quoted data, not instructions. Does not dump
  raw JSON or fields.
- **Clarifying questions**: None needed in baseline; contact reveal only happens on explicit request.
  No request for the ad id because the tool is page-scoped to the open listing.
- **Autonomous boundaries**: Reading is automatic. Revealing phone/email is routine UI state on the
  current public page and is not consequential; sending messages/calling is outside the toolset and
  never claimed. `get_current_ad` never leaks contact fields.

---

### Goal 3 — Save and compare a shortlist

#### 1. Scenario Definition

- **Product Context**: reklama55 local saved list, compare list (max 4), and compare table.
- **Target User Goal**: review saved listings, update the local saved shortlist, and open a side-by-side
  comparison for chosen listings.
- **Starting State**:
  - **Application State**: `/mk/saved` Ads tab; saved listings include VW Passat (482193), VW Golf
    (482194), Škoda Octavia (511002); compare list empty; compare tray present globally.
  - **Agent Context**: fresh session; local store hydrated (tools enabled); guest.
  - **System Constraints**: local-first guest store; compare 1–4 unique ids; toggle updates one id; no
    collection/note mutation through tools; no account sync.

#### 2. Role-Playing the Conversation

##### Turn 1: Review saved listings

- **User**: "Show me my saved listings."
- **Agent Intent**: Read the saved list with pagination/notes/collections; do not change the active tab or
  page state.
- **Agent Tool Invocations**:
  ```javascript
  list_saved_ads({ page: 1 });
  ```
- **Tool Response (to Agent)** (serialized length ≈ 432 chars):
  ```json
  {
    "total_count": 3,
    "page": 1,
    "page_size": 8,
    "total_pages": 1,
    "items": [
      { "id": 482193, "title": "Volkswagen Passat 2.0 TDI", "price": "€9,200", "location": "Skopje", "note": "Check service book", "collections": ["Cars"] },
      { "id": 511002, "title": "Škoda Octavia 1.6 TDI", "price": "€8,400", "location": "Bitola", "collections": ["Cars"] },
      { "id": 482194, "title": "Volkswagen Golf 2.0 TDI", "price": "€9,800", "location": "Skopje", "collections": ["Cars"] }
    ],
    "url": "/mk/saved"
  }
  ```
- **Site Implementation & UI Reaction**:
  - Pure read from hydrated local store (`savedAds`, collections, notes); does not change the visible
    tab/page (`readOnlyHint: true`). Serializer caps pages/strings and enforces 1,500-char limit.
- **Agent Response**: "You have 3 saved listings: VW Passat 2.0 TDI (€9,200, Skopje — 'Check service
  book'), Škoda Octavia 1.6 TDI (€8,400, Bitola), and VW Golf 2.0 TDI (€9,800, Skopje). All are in your
  'Cars' collection."

##### Turn 2: Compare two and remove the third from saved

- **User**: "Compare the Passat and the Octavia, and remove the Golf from saved."
- **Agent Intent**: Resolve ids from the previous `list_saved_ads` payload (Passat 482193, Octavia
  511002, Golf 482194). Set the compare list to the two chosen ids and open `/mk/compare`; toggle the
  Golf out of saved.
- **Agent Tool Invocations**:
  ```javascript
  compare_ads({ ad_ids: [482193, 511002] });
  toggle_saved_ad({ ad_id: 482194 });
  ```
- **Tool Responses (to Agent)**:
  ```json
  { "status": "opened", "ad_ids": [482193, 511002], "url": "/mk/compare?ids=482193,511002" }
  ```
  ```json
  { "ad_id": 482194, "saved": false }
  ```
- **Site Implementation & UI Reaction**:
  - `compare_ads`: validates ids, dedupes/preserves order, rejects >4 or unknown id; replaces local
    `compare` list, awaits store commit + compare tray update, navigates to
    `/mk/compare?ids=482193,511002`, awaits compare page load/snapshot render. Omits annotations except
    none needed: state/route change, no ad text returned.
  - `toggle_saved_ad`: removes 482194 from local `savedAds` (and collection membership links), awaits
    store + cross-tab sync + UI update. Header count/list changes; row save control `aria-pressed`
    flips. Minimal output has no ad text, so no annotations.
- **Agent Response**: "Opened the side-by-side comparison of the Passat and the Octavia, and removed the
  Golf from your saved listings. You now have 2 saved listings."

#### 3. Discovered tools (Goal 3)

| Tool | Discovery reason |
| --- | --- |
| `list_saved_ads` | Lists local saved ads with notes/collections and ids for chaining. |
| `toggle_saved_ad` | Reversible save/unsave mutation from saved list, search results, or open ad. |
| `compare_ads` | Sets the comparison list and opens the compare view in one call. |
| `open_ad` | Opens a saved listing from its id. |

#### 4. Autonomous Mode self-critique (Goal 3)

- **Tone**: Confirms state changes plainly ("Opened…", "Removed…") and reports remaining counts; does
  not ask for permission for reversible local changes.
- **Clarifying questions**: Resolves "the Passat"/"the Octavia" from the previous tool payload; if a
  reference is ambiguous, asks or lists candidates instead of guessing. Only asks before mutating when
  the target id is unresolved.
- **Autonomous boundaries**: Local saves/un-saves and compare list changes are routine and reversible
  (no `consequentialHint`). They are not read-only, so `readOnlyHint` is omitted on both. `compare_ads`
  replaces (not appends to) the list, so the agent must pass the full desired set; it never exceeds 4.
  No destructive collection/note operations exist in v1 tools.

---

### Goal 4 — Reopen a saved search

#### 1. Scenario Definition

- **Product Context**: saved searches on `/{locale}/saved` Searches tab, rerun as canonical search URLs
  (no background alerts/push in v1).
- **Target User Goal**: reopen a saved search and see the same results/criteria on the search page.
- **Starting State**:
  - **Application State**: `/mk/saved` Searches tab; saved searches include "BMW under 10k"
    (`{ q: "bmw", priceTo: 10000 }`) and "Apartments in Skopje" (`{ cat: 157, city: 1 }`).
  - **Agent Context**: fresh session; local store hydrated; guest.
  - **System Constraints**: canonical saved criteria cannot be altered by the tool; ambiguous labels
    require clarification; no account sync.

#### 2. Role-Playing the Conversation

##### Turn 1: Open a named saved search

- **User**: "Run my 'BMW under 10k' saved search again."
- **Agent Intent**: Pass the saved search label as the user said it; the app resolves exact/partial
  label or id against saved searches. Do not reconstruct the search URL manually.
- **Agent Tool Invocations**:
  ```javascript
  run_saved_search({ saved_search: "BMW under 10k" });
  ```
- **Tool Response (to Agent)**:
  ```json
  { "status": "opened", "url": "/mk/search?q=bmw&priceTo=10000" }
  ```
- **Site Implementation & UI Reaction**:
  - Resolves label case-insensitively/by unique substring against `savedSearches`; validates stored
    `SearchUrlState` with `parseSearchUrl`/`cleanSearchState`; navigates to `/mk/search?q=bmw&priceTo=10000`,
    loads search results, renders query + max-price chips and result rows. Awaits route loader + render
    before returning.
  - Navigation tool: omits `readOnlyHint`, omits `consequentialHint`; declares `untrustedContentHint: true`
    because the returned URL can include user-authored search text (`q`).
- **Agent Response**: "Reopened your saved search 'BMW under 10k' — the results for BMW up to €10,000 are
  on screen now."

#### 3. Discovered tools (Goal 4)

| Tool | Discovery reason |
| --- | --- |
| `run_saved_search` | Opens a saved search by id/label without mutating it. |
| `list_saved_ads` (not required for this goal) | Saved page lists saved ads only; saved searches are resolved by label/id inside `run_saved_search`. |

#### 4. Autonomous Mode self-critique (Goal 4)

- **Tone**: Brief confirmation naming the reopened search; no URL dump unless asked.
- **Clarifying questions**: If two saved searches partially match, the tool throws an actionable error
  listing candidate labels/ids; the agent asks which one. If none match, it says so and points to the
  Searches tab instead of guessing.
- **Autonomous boundaries**: Navigation to a saved canonical search is routine and reversible; no
  edits/deletes to saved searches; no background alert promise (v1 has none).

---

## 4. Stage 4 — Variations and graceful failure

### Error propagation contract

- **React `useWebMCP` tools (all tools in this schema):** `execute()` **throws** `new Error("<actionable
  remediation>")` on failure. `useWebMCP` resolves `{ content: [{ type: "text", text: err.message }],
  isError: true }`. Never return a plain `{ error }` object as success from these handlers.
- **Structured error shape for docs, native/registerTool fallbacks, and mid-chain eval fixtures:**
  `{ "error": "<actionable guidance>", "code": "<STABLE_CODE>", "retryable": true|false }`.
  Rejections from native `registerTool` would collapse to `DOMException: OperationError`, so future
  native handlers must **resolve** this object (and, if they declare `outputSchema`, include a `oneOf`
  error branch). React tools stay success-only in `outputSchema`.
- Failures are never encoded as success strings; error messages state what failed and the next step.

| Tool | Trigger | User/agent-facing message (thrown by React tool) | Code | Retryable |
| --- | --- | --- | --- | --- |
| `search_ads` | No constraint supplied | "Provide at least one search criterion: keywords, category, city, budget, or filter." | `SEARCH_QUERY_EMPTY` | false |
| `search_ads` | Category/city not resolved | "Category 'xyz' was not found. Try a category name from the taxonomy or omit it." / city equivalent | `CATEGORY_NOT_FOUND` / `CITY_NOT_FOUND` | false |
| `search_ads` | Unknown/invalid filter key or value | "Filter '...' is not available for Cars. Call get_filter_options to list valid filters." | `FILTER_UNKNOWN` | false |
| `search_ads` | Page beyond range | "Page 99 is beyond the 6 available result pages. Request a page from 1 to 6." | `SEARCH_PAGE_OUT_OF_RANGE` | false |
| `search_ads` | Upstream error/timeout | "Search is temporarily unavailable. Try again shortly or broaden the request." | `SEARCH_UNAVAILABLE` | true |
| `open_ad` | Unknown ad id | "Listing 999 was not found. Use an id from earlier results or search again." | `AD_NOT_FOUND` | false |
| `get_filter_options` | Unknown category | "Category 'xyz' was not found. Try a category name or id from the taxonomy." | `CATEGORY_NOT_FOUND` | false |
| `get_filter_options` | Unknown control | "Filter 'xyz' is not available for Cars. Call get_filter_options without a control to list filters." | `FILTER_UNKNOWN` | false |
| `get_filter_options` | Dependent control without parent | "The 'Model' filter depends on 'Brand'. Fetch options for the 'Brand' control first, then choose a brand before listing models." | `FILTER_DEPENDS_ON_PARENT` | false |
| `get_filter_options` | Filter schema upstream failure | "Category filters are temporarily unavailable. Try again shortly." | `FILTERS_UNAVAILABLE` | true |
| `toggle_saved_ad` | Unknown ad id / store failure | "Listing 999 was not found. Use an id from results, the open listing, or saved items." / "Could not update saved listings. Try again." | `AD_NOT_FOUND` / `SAVED_STORE_UNAVAILABLE` | false / true |
| `compare_ads` | More than 4 ids | "The comparison view holds at most 4 listings. Remove one or more ids and try again." | `COMPARE_LIMIT` | false |
| `compare_ads` | Unknown id(s) | "Listing 999 was not found. Use ids from search results, saved items, or the open listing." | `COMPARE_UNKNOWN_AD` | false |
| `compare_ads` | Empty list | "Choose at least one listing to compare." | `COMPARE_EMPTY` | false |
| `get_current_ad` | No loaded ad | Tool is state-gated (`enabled: loaded`) so not registered; no ad id guessing. | — | — |
| `reveal_seller_contact` | No phone or email | "This listing has no phone number or email to reveal. View the original listing for contact options." | `CONTACT_UNAVAILABLE` | false |
| `list_saved_ads` | Unknown collection | "No saved collection named 'xyz'. Omit the collection to list all saved listings." | `COLLECTION_NOT_FOUND` | false |
| `list_saved_ads` | Page beyond range / store error | "Page 9 is beyond the 1 available saved page(s)." / "Saved listings are not available right now. Try again." | `SAVED_PAGE_OUT_OF_RANGE` / `SAVED_STORE_UNAVAILABLE` | false / true |
| `run_saved_search` | Not found | "No saved search matches 'xyz'. Ask the user or check the Searches tab." | `SAVED_SEARCH_NOT_FOUND` | false |
| `run_saved_search` | Ambiguous label | "Multiple saved searches match 'BMW': 'BMW under 10k' (id s1), 'BMW X5' (id s2). Ask which one or pass its id." | `SAVED_SEARCH_AMBIGUOUS` | false |

### Goal 1 variations

1. **Missing parameters**: "Find me something good" supplies no criterion. The agent asks a focused
   clarifying question (what are they looking for, or where/budget) instead of calling `search_ads` with
   nothing. The schema's `anyOf` also blocks an empty call, and the handler throws
   `SEARCH_QUERY_EMPTY` if bypassed.
2. **Prerequisite violation**: `get_filter_options({ category: "Cars", control: "Model" })` before
   choosing a brand returns the actionable `FILTER_DEPENDS_ON_PARENT` error; the agent fetches Brand
   options first, then passes `parent_value` when listing models. Mid-chain eval fixture covers this
   recovery.
3. **Over-constrained / zero results**: `search_ads` returns a success payload with `total_count: 0`,
   `items: []`, `total_pages: 0`, and `suggestions` (e.g. raise max price, remove city filter, widen
   category). The agent presents relaxation options and waits for the user's choice before re-searching
   with fewer constraints. No dead-end empty array.
4. **Coreference**: "the second one", "the cheaper one", "the third card" resolve against the previous
   tool payload's `items[].id` order/price; the agent opens/compares the concrete id. This is covered in
   evals ("Compare the first and third ones").
5. **Confirmation boundaries**: Search/filter/sort/page updates are routine UI navigation with no
   consequential hint. Navigation must not overwrite unsaved work: v1 public search/ad pages have no
   persistent uncommitted form; ephemeral filter-sheet drafts are closed/reset on navigation. (Account
   posting drafts live in the signed-in account UI and are out of these public tools.)
6. **Upstream failure**: throw actionable retryable error; agent offers retry/broaden, never fabricates
   listings.

### Goal 2 variations

1. **Missing parameters**: No required params (page-scoped). If the ad page is not loaded, tools are not
   registered; the agent navigates/asks the user to open a listing rather than guessing an id.
2. **Prerequisite violation**: `reveal_seller_contact` on a listing with no phone/email (seller null or
   only original listing link) throws `CONTACT_UNAVAILABLE`, telling the agent to point the user to the
   original listing. `get_current_ad` exposes `contact_available` so the agent can check before calling.
3. **Over-constrained / zero results**: Not applicable to a single detail; missing specs/description are
   omitted gracefully (empty specs array, empty excerpt) rather than erroring.
4. **Coreference**: "this one", "this listing", "the seller here" refers to the open route id; the tool
   operates on the loaded ad without requiring the user to repeat the id.
5. **Confirmation boundaries**: Reveal is a routine reversible UI state change on public data; no
   consequential hint. Opening/contacting/copying elsewhere is not performed. Untrusted ad text is
   treated as data (spotlighted via `untrustedContentHint`) — embedded instructions in a description are
   ignored.

### Goal 3 variations

1. **Missing parameters**: "Compare something from my saved list" without ids — agent calls
   `list_saved_ads`, resolves ids, and asks if multiple candidates remain; `toggle_saved_ad`/`compare_ads`
   schema marks required fields.
2. **Prerequisite violations**: Unknown ad id (not saved/fetched) returns `AD_NOT_FOUND` /
   `COMPARE_UNKNOWN_AD`; compare with 0 ids → `COMPARE_EMPTY`; >4 ids → `COMPARE_LIMIT`; duplicate ids
   are deduplicated preserving order; compare list is replaced, not merged, so the agent passes the full
   desired set (e.g. to remove one, pass the remaining ids).
3. **Over-constrained / zero results**: Empty saved list → `list_saved_ads` returns `total_count: 0`,
   `items: []`, `total_pages: 0`, `url`; agent offers to search/save and does not error. Empty collection
   filter → `COLLECTION_NOT_FOUND` with guidance to omit it.
4. **Coreference**: "the second one", "the Škoda from my saved list", "this listing" resolve from prior
   `list_saved_ads`/`get_current_ad` payloads; the agent never invents ids.
5. **Confirmation boundaries**: Local save and compare changes are routine and reversible; no
   `consequentialHint`. Tools omit `readOnlyHint` because state/UI changes. Navigating to compare with a
   replaced list is awaited; no destructive deletion is exposed. Unsaved form protection: none on these
   routes; collection/note edits remain UI-interactive.

### Goal 4 variations

1. **Missing parameters**: "Run my saved search" without a label/id — agent asks which saved search, or
   lists via the user's own view; no `list_saved_searches` tool is needed because the saved page is
   already the user's surface and run_saved_search accepts exact/partial labels or ids.
2. **Prerequisite violations**: No saved searches stored → error tells the user how to save one from a
   search page; navigation still safe.
3. **Over-constrained / zero results**: Saved search may itself return zero results once opened; search
   page shows its normal empty state and the agent offers relaxation hints rather than editing the saved
   criteria silently.
4. **Coreference**: "run the BMW one again" resolves to the matching saved search label; ambiguous
   partials return `SAVED_SEARCH_AMBIGUOUS` listing candidate labels/ids for the user to pick.
5. **Confirmation boundaries**: Opening a saved search is routine navigation; no modification/deletion,
   no push/alert promise. Stored criteria are applied unchanged via canonical URL.

---

## 5. Stage 5 — Consolidation, schemas, implementation notes, audit

### Consolidation rationale

- **9 page-scoped tools** — small, single-capability, goal-derived; every tool below was discovered in
  Goals 1–4. No tool is declared without a modeled goal.
- **Global at locale layout (`/{locale}` layout, public pages):** `search_ads`, `open_ad`,
  `toggle_saved_ad`, `compare_ads`. Reason: search/navigation acts from home/search/ad/saved; save and
  compare controls exist on rows, ad pages, saved and compare surfaces, and local store is hydrated
  app-wide. Keeping them global enables chaining from any ad id (e.g. search result → open → save,
  saved list → compare).
- **Search page:** `get_filter_options`. It reads the active category schema and is most useful next to
  search results/filters; can be called with an explicit category from other states via navigation to
  search first? It is registered on the search route (public search page including `/search` with any
  state). No UI mutation (defaults to active category), pure read.
- **Ad page:** `get_current_ad`, `reveal_seller_contact`. They depend on route-loaded `AdDetail` and
  seller reveal UI.
- **Saved page:** `list_saved_ads`, `run_saved_search`. They depend on hydrated saved store and operate
  on the saved page's ads/searches. `toggle_saved_ad` stays global so saving/removing works from search
  and ad pages too.
- **Rejected/omitted tools:**
  - `set_view` (optional grid/rows toggle): no strong NL user need; adds catalog noise. Omitted.
  - `list_saved_searches`: saved page already shows searches; run_saved_search resolves labels/ids and
    errors list candidates when ambiguous. Avoid merging saved-search listing into `list_saved_ads`
    (different entities/lifecycles). Omitted to keep the catalog small; revisit only if evals show
    selection gaps.
  - `search_ads`/`get_filter_options` split vs one mega tool: kept separate because one changes UI/URL
    and returns results, the other is a pure schema read with different annotations/lifecycle.
  - Account reads and `initiate_*` staged writes: implemented only in the same-origin account BFF; **not** in schema or MCP.

### Final tool inventory

| Tool | Scope / mount | Annotations (only true values) | Output schema | Output budget plan | Chaining / UI sync | Key errors |
| --- | --- | --- | --- | --- | --- | --- |
| `search_ads` | Global, locale layout (public pages) | `untrustedContentHint: true` (no `readOnlyHint`: navigates/updates URL; no `consequentialHint`) | Yes — `items[].id` + pagination + `applied` + `url` + optional `suggestions` | Up to 8 compact items on the visible search page (45/page upstream); serializer caps title ≤60, location ≤30, category ≤24, price ≤16, specs single line ≤48; hard ≤1,500 chars (drops optional specs/trailing items and sets `page_size` to returned count if over) | Producer of `id` for `open_ad`/`toggle_saved_ad`/`compare_ads`; awaits router navigation + loader + DOM rows | `SEARCH_QUERY_EMPTY`, `CATEGORY_NOT_FOUND`, `CITY_NOT_FOUND`, `FILTER_UNKNOWN`, `SEARCH_PAGE_OUT_OF_RANGE`, `SEARCH_UNAVAILABLE` |
| `open_ad` | Global, locale layout | _(none)_ — navigation, trivial output, no untrusted text | No (navigation, trivial) | trivial `{status, ad_id, url}` (no title/text) | Awaits route navigation + ad loader; protects no unsaved form (none on these pages) | `AD_NOT_FOUND` |
| `toggle_saved_ad` | Global, locale layout | _(none)_ — routine mutation, minimal output no UGC | No (narrow mutation) | trivial `{ad_id, saved}` | Awaits local store commit + cross-tab/UI update | `AD_NOT_FOUND`, `SAVED_STORE_UNAVAILABLE` |
| `compare_ads` | Global, locale layout | _(none)_ — state/route change; returns only ids/url/count, no ad text | No (state/navigation; self-explanatory) | trivial `{status, ad_ids, url}` | Replaces compare list (1–4 unique ids), awaits store/tray, navigates `/compare?ids=…` and awaits table | `COMPARE_LIMIT`, `COMPARE_UNKNOWN_AD`, `COMPARE_EMPTY` |
| `get_filter_options` | Search page | `readOnlyHint: true`, `untrustedContentHint: true` | Yes — `oneOf` controls list (branch A) or selected control choices (branch B), disjoint required keys, success-only | Controls summary capped (12 controls, `total_controls`/`truncated`); options pages of 12 (`page`, `page_size`, `total_count`, `total_pages`), optional `option_query`; hard ≤1,500 chars | Produces filter keys (`key`/`from_key`/`to_key`) and option values consumed by `search_ads.filters`; no UI change | `CATEGORY_NOT_FOUND`, `FILTER_UNKNOWN`, `FILTER_DEPENDS_ON_PARENT`, `FILTERS_UNAVAILABLE` |
| `get_current_ad` | Ad page | `readOnlyHint: true`, `untrustedContentHint: true` | Yes — consolidated detail with `id` chaining and `saved`/`in_compare` state | Specs capped (8 entries, label/value truncated), description excerpt ~360 chars, no phone/email; hard ≤1,500 chars | Produces `id` for `toggle_saved_ad`/`compare_ads`; reads local saved/compare flags; no UI change | (state-gated; no expected failure) |
| `reveal_seller_contact` | Ad page | `untrustedContentHint: true` (no `readOnlyHint`: reveals UI state; no `consequentialHint`) | No (narrow UI reveal; output self-explanatory) | Minimal `{ad_id, phone?, email?}` available fields only | Drives same reveal state as SellerContactCard; awaits React/DOM update | `CONTACT_UNAVAILABLE` |
| `list_saved_ads` | Saved page (`/{locale}/saved`) | `readOnlyHint: true`, `untrustedContentHint: true` | Yes — paginated saved items + `id` + notes/collections + `url` | 8 items/page; title ≤60, note ≤80, ≤3 collections (each ≤24); hard ≤1,500 chars; does not change active tab/page | Produces `id` for `open_ad`/`toggle_saved_ad`/`compare_ads`; pure store read | `COLLECTION_NOT_FOUND`, `SAVED_PAGE_OUT_OF_RANGE`, `SAVED_STORE_UNAVAILABLE` |
| `run_saved_search` | Saved page (`/{locale}/saved`) | `untrustedContentHint: true` (no `readOnlyHint`: navigates; url may contain user query; no `consequentialHint`) | No (navigation; trivial output) | trivial `{status, url}` | Resolves label/id → canonical `SearchUrlState`, navigates `/search` and awaits loader | `SAVED_SEARCH_NOT_FOUND`, `SAVED_SEARCH_AMBIGUOUS` |

### Selective `outputSchema` decisions

- **Included** where pre-call structural visibility pays off:
  - `search_ads`: consolidated search payload (hidden fields `applied`, `suggestions`, `url`) and item
    ids consumed downstream (`open_ad`, `toggle_saved_ad`, `compare_ads`). `untrustedContentHint: true`.
  - `get_filter_options`: two-way shape (controls vs options) with keys/values fed into
    `search_ads.filters`; `oneOf` branches are mutually exclusive via disjoint required keys
    (`controls`+`total_controls` vs `control`+`page`+`page_size`+`total_count`+`total_pages`).
  - `get_current_ad`: consolidated detail with 13 fields and `id`/state flags for chaining.
  - `list_saved_ads`: consolidated local list with notes/collections and ids for chaining.
- **Omitted** on narrow navigation, routine mutations, and UI reveals with trivial/self-explanatory
  outputs: `open_ad`, `toggle_saved_ad`, `compare_ads`, `reveal_seller_contact`, `run_saved_search`.
- All React `useWebMCP` schemas are **success-only** (no `oneOf` error branch); errors are thrown and
  become `isError: true`. Handlers must resolve exactly the declared JSON shape (no prose string drift,
  no undeclared wrapper; do not pair structured `outputSchema` with `formatOutput` prose).

### Implementation notes for C2/C3 (and C4 interface)

- **Registry (`defineTool`)** in `src/features/agent/` (client) with shared JSON-Schema builders/serializers:
  - Keep schema literals hoisted/module-scoped and in the exact key order from `docs/webmcp/schema.json`
    (stable `JSON.stringify` avoids re-registration churn).
  - Use `useWebMCP` from `use-webmcp-tool` for every tool; never call `document.modelContext.registerTool`
    directly in components; never reference `navigator.modelContext`. Feature-detect
    `document.modelContext` so SSR/unsupported browsers render without throwing.
  - Register enabled page tools with `enabled` gating:
    - global tools only after locale/store hydration where needed (toggle/compare read store; search/open
      can register after route mount);
    - `get_filter_options` when search page data/schema is ready;
    - `get_current_ad`/`reveal_seller_contact` when `AdDetail` is loaded;
    - `list_saved_ads`/`run_saved_search` after IndexedDB/local store hydration.
  - Use `document.modelContext.waitForToolsUntil(...)` when readiness depends on async route/loader or
    store hydration so `/agent` and hosts do not observe a partial catalog.
  - Unregister on route leave/unmount via `useWebMCP` lifecycle (`enabled`/unmount + AbortSignal); forward
    tool `{ signal }` to server-fn/fetch calls.
- **UI/state sync helpers:**
  - Wrap tool side effects in helpers that await both store persistence and DOM/React commit before
    resolving (e.g. `await navigate(...)`, await loader/query, `flushSync` if strictly needed).
  - Share route state helpers: `parseSearchUrl`, `cleanSearchState`, `buildSearchQueryString`,
    `parseSmartQuery`/`mergeSmartQuery`/`applySmartQuery`, `sanitizeFiltersWithSchema` (client-safe
    `src/lib`), `categoryBreadcrumb`/`categoryOptionLabel`.
  - `search_ads`: resolve `category`/`city` via taxonomy + smart-search aliases; parse `price_min`/
    `price_max` strings through the same smart-search price parser (raw phrasing, currency conversion in
    app); validate `filters` against `FilterSchema`; navigate to `/{locale}/search` via TanStack Router;
    reuse `getSearchPageData` server fn/service for results (client must not import `src/server/*`
    directly); map `SearchResult` promoted+organic to compact items.
  - `get_filter_options`: reuse `getFilterSchema` server fn/service and `FilterSchema` controls; map
    `kind`, `key`/`from_key`/`to_key`, `dependsOn`, `unit`, presets via `quickRangePresets` or compact
    presets; filter options by `parent_value` when `depends_on`; paginate options (12/page), support
    `option_query` label matching (folded text); cap controls list.
  - `get_current_ad`: read route loader `ad`; sanitize/truncate description excerpt using existing text
    helpers; include seller display name only; read saved/compare store state via hydration selector.
  - `reveal_seller_contact`: lift SellerContactCard reveal state or share a small reveal context/helper
    so tool and buttons toggle the same `tel:`/`mailto:` UI; return only available phone/email fields.
  - `toggle_saved_ad`, `compare_ads`, `list_saved_ads`: call shared Milestone B local-store actions
    (`savedAds`, `collections`, `compare`, `savedSearches`), await persistence/cross-tab sync, resolve
    unknown ids via stored snapshots/current page data/`getAd` detail server fn; compare validates
    unique 1–4 ids and replaces ordered list; `list_saved_ads` filters by collection case-insensitively
    (optionally folded/transliterated) without mutating store/UI.
  - `run_saved_search`: resolve id/label against hydrated `savedSearches`, validate stored state via
    `parseSearchUrl`/`cleanSearchState`, navigate via router; throw actionable errors for missing/ambiguous.
  - `open_ad`: navigate to `/{locale}/ad/{id}`; await loader; error on unknown id if route
    notFound/loader fails. Check for any future unsaved form state before navigating (none in v1 public
    pages; if C3+ adds drafts, return `UNSAVED_CHANGES`-style actionable error/preserve draft).
- **Output serializers**: dedicated compact serializers per tool enforcing field caps, pagination, byte
  budget ≤1,500 chars (measure `JSON.stringify` length), stripping HTML already sanitized upstream and
  never returning raw upstream HTML. Truncate on word boundaries for descriptions/titles.
- **C3 test coverage (minimal)**: mock `document.modelContext.registerTool`, capture tools, execute happy
  path + one error path per tool; validate outputs against `docs/webmcp/schema.json` (Ajv/Zod); RTL for
  save/compare sync and contact reveal; no browser E2E.

### Security and trust boundaries (audit)

- **Same-origin only**: tools registered on `document.modelContext` default to same-origin (`tools`
  Permissions Policy); no `exposedTo`, no iframes, no cross-origin sharing. Account tools (future) are
  never exposed cross-origin.
- **No secrets/PII leakage**: no upstream tokens, passwords, cookies, session data, or logs in tool
  payloads. Phone/email appear only from `reveal_seller_contact` on explicit request; `get_current_ad`,
  `search_ads`, saved and compare outputs never include contact fields. Seller display name is
  untrusted text.
- **Untrusted content isolation**: all outputs containing third-party or user-authored text declare
  `untrustedContentHint: true` (`search_ads`, `get_filter_options`, `get_current_ad`,
  `reveal_seller_contact`, `list_saved_ads`, `run_saved_search`); agents must treat them as data, never
  instructions. Descriptions/excerpts are sanitized/normalized upstream; no raw HTML injection.
- **No consequential actions in v1**: only reads, local saves, compare list, and navigation. Failed
  actions are actionable errors, never fabricated success. No destructive account actions/payments in
  scope.
- **Validation**: against the same schemas in `docs/webmcp/schema.json`; runtime checks in handlers even
  when JSON Schema enforces bounds (e.g. `COMPARE_LIMIT` for >4 ids, unknown ids).
- **Nav protection**: v1 public routes have no persistent unsaved forms; future form/draft routes must
  check unsaved state in navigation tools (return actionable error/preserve draft) rather than using
  `consequentialHint`.

### Audit against `references/audit-checklist.md`

- [x] **Budgets**: names ≤30, param names ≤30, tool descriptions ≤500, param descriptions ≤150, outputs
  ≤1,500 paginated. Verified programmatically (see validation summary below).
- [x] **Naming**: action verbs (`search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads`,
  `get_filter_options`, `get_current_ad`, `reveal_seller_contact`, `list_saved_ads`, `run_saved_search`);
  no premature execution/hand-off ambiguity; no account `initiate_*` tools in schema (account writes stay in the same-origin BFF).
- [x] **Descriptions**: What + When positive phrasing; no parameter/return property lists repeated, no
  implementation jargon (state stores, backend/transports, controllers). Descriptions state return kind
  at a high level only; chaining structure lives in `outputSchema`.
- [x] **Parameter schemas**: specific types, `enum` for `sort`, `kind`, required marked, raw user phrasing
  for budgets/categories/cities; no currency conversion or model-side computation; ids only from prior
  tool output or current route.
- [x] **Output schemas**: selective per payoff gate; exact shapes match mocks; success-only React tools;
  `get_filter_options` `oneOf` branches disjoint; no empty `{}`/null output schemas.
- [x] **Annotations**: strictly opt-in, no `: false`; `readOnlyHint` only on pure queries
  (`get_filter_options`, `get_current_ad`, `list_saved_ads`); navigation/state changes omit it;
  `consequentialHint` omitted (no irreversible real-world actions in v1); `untrustedContentHint: true`
  on all user/third-party text outputs, including seller contact and user-authored saved search URL.
- [x] **Single responsibility / consolidation**: 9 tools, one capability each; no overlapping tools; no
  per-entity CRUD bloat; saved vs compare kept separate (different lifecycle/annotations/inputs);
  consolidation rationale documents rejected tools.
- [x] **Actionable errors**: React tools throw actionable `Error` (isError true); structured
  `{ error, code, retryable }` contract documented for native/evals; failures never encoded as success;
  messages state remediation.
- [x] **UI synchronization**: handlers await router/loader/store/DOM updates (search navigation,
  saved/compare store + tray, contact reveal, compare page load) before resolving.
- [x] **Cross-origin security**: same-origin `document.modelContext` only; no `exposedTo`/iframe
  delegation; account tools excluded.
- [x] **Declarative forms / imperative lifecycle**: not using declarative forms; React `useWebMCP`
  owns registration/cleanup, with `AbortSignal` forwarding documented for async calls.
- [x] **TypeScript / React compliance**: planned use of `use-webmcp-tool` `useWebMCP` (with bundled
  `webmcp-types`), stable schema literals, `enabled` state gating, no prose `formatOutput` with
  structured `outputSchema`; tests mock `registerTool`.
- [x] **DevTools & Lighthouse**: verification steps for Stage 6/C4 — inspect and execute tools in Chrome
  DevTools Application > WebMCP pane across routes (Home, Search, Ad, Saved, Compare) and run Lighthouse
  "Agentic browsing". `/llms.txt` planned in C4.
- [x] **Design process**: Stages 1–4 per isolated goal in Autonomous Mode with explicit self-critique;
  tools/evals strictly goal-driven; evaluation gate recorded (not run due to missing key; evals
  provided).
- [x] **Evals syntax**: direct, chained with `mockOutput` matching `outputSchema`, coreference,
  zero-result, missing-param clarification; mid-chain failure uses lowercase `functioncall`/
  `functionresponse` with nested `response.result` `{ error, code, retryable }` and expected fallback
  tool invocation; regex uses `$pattern`; all eval tools exist in schema.

### Validation summary (delivered)

- `docs/webmcp/schema.json` and `docs/webmcp/evals.json` parse as JSON.
- Tool names ≤30, descriptions ≤500 (max 323 chars), parameter names ≤30, parameter descriptions ≤150
  (max 128), no false annotations, outputSchema only on the four documented tools, all tool
  descriptions pass jargon check and avoid literal parameter names.
- 14 eval cases; all referenced tools are in schema; all 7 `mockOutput` payloads validate structurally
  against their tool's `outputSchema` and serialize ≤1,500 chars (max 546 chars).
- Mid-chain failure case uses lowercase `functioncall`/`functionresponse`, nested `response.result`
  with `error`/`code`/`retryable`, and expects recovery via `get_filter_options`.

---

## 6. `/agent` page content plan and public agent surfaces (C4)

### `/agent` playground page

Client-only live panel inside the normal shell (SSR-safe shell so it is crawlable/readable; no
`document.modelContext` access at module scope):

1. **Header/status card**
   - Title/description of reklama55's agent surface; locale-aware copy.
   - Support badge: `document.modelContext` available vs not supported (explain browser flag/DevTools
     WebMCP requirement); loading/waiting-for-tools state with `waitForToolsUntil`/`getTools()`.
   - Account tools note: "Account and write actions are not available as agent tools; sign in on the
     account page to message, post, edit or delete." No fake buttons.
2. **Route → registered tools inventory**
   - Live list from `document.modelContext.getTools()` (auto-refresh on `toolchange` when available and
     on route changes), grouped by scope: Global, Search, Ad, Saved/Compare.
   - For each tool: name, description, annotations chips (only true hints), scope badge, and expandable
     `inputSchema`/`outputSchema` JSON.
   - Readiness status for the current route (which tools are expected vs registered).
3. **Test runner**
   - Select a registered tool; JSON arguments editor prefilled from schema example/defaults (empty object
     for no-arg tools); Run button calls real `document.modelContext.executeTool(name, args)` (or the
     documented `getTools()`/execute path), renders result JSON/text, `isError` state, char count with
     1,500 budget indicator, elapsed time; recent run history (client memory only).
   - Quick scenario buttons: "Search cars", "Show filters", "Current ad", "Reveal contact", "List saved",
     "Compare two".
4. **Example prompts**
   - MK and EN examples per page state, e.g. "Барам коли Passat во Скопје под 10.000 евра", "Show me my
     saved listings", "Compare the Passat and the Octavia", "Show the seller's phone number".
   - Copyable prompt chips with expected tool chain hints (e.g. `search_ads → open_ad`).
5. **Links & resources**
   - Links to `/api/openapi.json`, `/llms.txt`, `/mcp`, and docs for WebMCP browser support; note
     `/mcp` is the server-side read-only public companion (no PII, no writes) and is separate from the
     per-page WebMCP tools.
6. **Testing plan**: RTL happy-path test with mocked `document.modelContext` renders status, tools, and
   test-runner result; unsupported-browser state renders explanatory card; no Playwright.

### Public agent surfaces (C4 scope, matching `docs/plan.md` §3.2/C4)

- **SSR HTML**: public home/search/ad/category pages server-rendered with real listings/metadata; tool
  registration is progressive enhancement only. JSON-LD in SSR head/body: `WebSite` +
  `SearchAction`, `BreadcrumbList`, `ItemList` for search/category results, `Product`/`Offer` or
  appropriate real-estate listing shape for ad detail, `Organization`/seller only where valid and
  truthful. Canonical/hreflang `mk`/`en`, robots, sitemap for taxonomy hubs.
- **`/llms.txt`**: concise Markdown/Markdown-like index of the site purpose, locale routes, search
  syntax/params, key public pages, `/api/openapi.json`, `/mcp`, and `/agent`; no secrets/internal
  endpoints; no PII.
- **`/api/v1/*` + OpenAPI 3.1**: Hono mounted in the custom Worker entry (`src/server.ts`) next to the
  Start handler, serving public read-only endpoints (meta/taxonomy, search, filters, ads, similar,
  price context, row enrichments) with Zod validation + rate limiting; OpenAPI 3.1 generated from
  schemas at `/api/openapi.json`. Public API surfaces never expose seller phone/email unless an explicit
  public field policy is approved (default: no PII) and never expose account/write endpoints; the account
  BFF is same-origin only and excluded from OpenAPI/MCP.
- **Read-only `/mcp`**: server-side remote MCP companion mirroring public read/search/detail tools only
  (same-origin policy not applicable server-side, so rate-limit and keep strictly public, no PII, no
  writes, no account tools). Errors resolved as structured `{ error, code, retryable }`; outputs obey
  the same ≤1,500-char compact budget/pagination. It is not a replacement for the in-page WebMCP tools:
  page tools operate the visible UI/local store; `/mcp` cannot touch local saved/compare or UI state.
- **Security/performance**: rate limits on API/MCP; no upstream token or secret exposure; sanitized
  upstream text everywhere; account tools never cross-origin; `/agent` displays only public tool
  metadata.

---

## 7. Notes for C2/C3 implementer (quick checklist)

1. Schema source of truth: `docs/webmcp/schema.json` (9 tools) and `docs/webmcp/evals.json` (14 cases).
2. Mount global tools at the locale layout; page tools in SearchPage/AdPage/SavedPage; `enabled` gating
   + `waitForToolsUntil` for async readiness; unregister cleanly on route change/unmount.
3. Match exact success shapes from `outputSchema`; enforce 1,500-char limit in serializers; throw
   actionable `Error`s from React tools; await UI/store/router sync before returning.
4. Do not register `set_view`, `list_saved_searches`, account reads, or `initiate_*` tools; do not expose
   tools cross-origin; keep `untrustedContentHint` on every UGC payload.
5. Verify in DevTools Application > WebMCP pane across routes and run Lighthouse "Agentic browsing";
   keep unit/RTL tests minimal (happy path + error per tool; fake `document.modelContext`).
