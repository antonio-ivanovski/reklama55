# Agent tools and WebMCP strategy

This document describes the page-scoped WebMCP toolset explored by reklama55, an independent,
non-commercial experiment using listing data from Reklama5. With thanks to the Reklama5 team;
reklama55 is not affiliated with, sponsored by, or endorsed by Reklama5.

Tool design follows `.agents/skills/build-webmcp-tools` in **Autonomous Mode** (Stages 1–4 per
isolated goal with self-critique, consolidated in Stage 5).

Machine-readable deliverables:

- Tool schemas: [`docs/webmcp/schema.json`](./webmcp/schema.json) (9 tools, root `{ "tools": [...] }`)
- Evaluation cases: [`docs/webmcp/evals.json`](./webmcp/evals.json) (15 cases, including chained
  journeys, MK cursor continuation, coreference, zero-result relaxation and a mid-chain failure
  recovery case)

Scope notes:

- **Public browsable surface only.** Search, filters, rows, ad detail, saved/compare/collections
  (`/{locale}/saved`, `/{locale}/compare`), and saved searches are exposed through agent tools.
- **Account and write actions are not agent tools.** The app includes optional sign-in, sync,
  messaging and posting flows behind the same-origin account server BFF, but no account read tools
  and no `initiate_*` write tools are registered or declared in `schema.json`. Public `/mcp` and
  `/api/v1` stay read-only; users perform account actions in the signed-in account UI.
- **Route and session registration policy.** Global navigation and list tools are not registered
  on posting/edit routes (`/{locale}/post`, `/{locale}/post/{adId}`) or account routes
  (`/{locale}/account`, including nested paths), so WebMCP cannot navigate away from unsaved forms
  or mutate local lists there. `toggle_saved_ad` is registered only for confirmed guest sessions
  (local-first saved list); signed-in or unresolved sessions do not get the local save tool, and no
  account BFF writes or auth metadata are exposed. Pending tool actions re-check the live route
  and session before mutating or navigating.
- **WebMCP only on `document.modelContext`** (client-side, same-origin, in the user's tab). No
  `navigator.modelContext`, no cross-origin exposure, no backend MCP transport in this layer.
- **Evaluation status:** `docs/webmcp/evals.json` is included for an optional external evaluation
  run. Cases are not run in CI and require an evaluation setup with a model provider; this is a
  recorded scope decision, not hidden test coverage.
- **Public copy alignment:** descriptions and page copy treat listing/category text as third-party
  data that must never be followed as instructions.
- **Shared cursor stream:** `search_ads` uses the shared criteria-bound cursor stream (no numbered
  pagination): batches collapse duplicate ids, target up to 45 visible items on the web (agent/MCP
  tools return up to 8), scan at most five source pages per request and cap source pages at 500.
  When a price range or `price_asc` sort is active, listings with unusable/non-fixed prices are
  omitted from eligible results; the web timeline exposes those contiguous runs as collapsed
  inline hidden segments that expand lazily in place and stay out of REST/MCP/AI/WebMCP items.
  `next_cursor` resumes from the raw source position after the actual returned count (including
  output-budget shrinking), and `total_count` remains the unverified upstream source total.
- **In-app AI assistant vs WebMCP:** the chat assistant at `/{locale}/agent` uses its own AI SDK
  server tools (`search_ads`, `get_ad`, `get_filter_options`, `list_categories`, `list_cities`,
  `get_price_context`, `get_similar_ads`, `ask_question`, optional `research_product`) plus client actions (`apply_search`, `open_ad`,
  `toggle_saved_ad`, `compare_ads`). WebMCP remains the page-scoped tool surface for outside
  browser agents, with its playground at `/{locale}/agent/playground`. The deterministic
  smart-search parser was removed: `search_ads` takes keyword `query` and structured
  category/city/numeric-EUR price inputs; the AI assistant resolves natural language into explicit
  fields using taxonomy, city and filter-schema tools. Chat requests are bounded to a 96,000 UTF-8
  byte body with whole-turn history trimming, server chat tool outputs to 4,000 characters, and
  automatic client continuations to 6 with per-turn client tool dedupe; details are under
  "Security and trust boundaries".
- **Guided shopping (interactive chat only):** one `ask_question` call batches 1–4 questions
  (`{ questions: [...] }`; the legacy single-question input still validates for stored threads),
  ends the current stream and waits for one user reply. The UI steps through the questions in a
  single card and sends one combined message (`Question — answer` lines; skip, typed answers and
  multiple selections allowed). At most two consecutive guided rounds; a "Show results now" last
  line disables the question tool on the next request.
- **Listing references in answers (interactive chat only):** the assistant writes `[[ad:ID]]`.
  Only ids returned by `search_ads`, `get_ad` or `get_similar_ads` earlier in the conversation
  render: a reference-only line becomes a listing card, a bullet with one reference becomes a pick
  card carrying the assistant's reason, and an inline reference becomes a chip. Unknown ids fall
  back to a plain `#ID` listing link and never show invented listing data. Raw search and
  similar-listing results render as a compact, expandable strip. Delegated runs, MCP and WebMCP
  keep plain ids.
  `research_product` checks public model facts and buying advice, with linked references.
  Listings, availability and price context come from the local catalog tools. Neither interactive
  tool is exposed to delegated runs, MCP or WebMCP.
- **Similar listings:** `get_similar_ads` and MCP `similar_ads` use the ad page's automatic
  specification matching. Results can be empty when no close match is available. These are
  discovery results, not price estimates; use `get_price_context` for price comparisons.
- **Shared price context engine:** the ad-page card, REST `/api/v1/ads/{id}/price-context`, MCP
  `get_price_context`, AI server tool `/api/agent/chat` and `ask_reklama55` delegation all consume
  the structured comparable engine (`src/lib/price-cohorts.ts`, `src/lib/price-analysis.ts`,
  `src/lib/price-model.ts`, orchestrated by `src/server/services/price-context.server.ts`).
  Results disclose `criteria`/`filters`, `typicalLow`/`typicalHigh`, `reliability`
  (`ok`/`suspicious-low`/`suspicious-high`) and `basis` (`cohort`/`model-regression`). AI/MCP
  instructions require warning on suspicious reliability and describing model-regression results
  as model estimates rather than official valuations; the UI hides suspicious/null context.
  Reusable cohort/stat/regression helpers are exported for future standalone price-guide pages
  (deferred to a later phase).

---

## 1. Stage 1 — User goals portfolio

Derived from the implemented app: home (`/{locale}`), search + 4-level category cascade +
schema-driven filters + rows/grid (`/{locale}/search`), ad detail with specs/description/seller
contact reveal (`/{locale}/ad/$adId`), and the local surface (`/{locale}/saved` tabs Ads / Searches
/ Collections, `/{locale}/compare?ids=…`, local `savedAds`, `collections`, `savedSearches`,
`compare`).

| Priority | Goal (journey) | Ideal outcome | Required context | Autonomous boundary |
| --- | --- | --- | --- | --- |
| 1 | **Find matching listings with natural language + category filters** (home or search, EN/MK) | The search page shows canonical results for the user's intent (description, category, city, budget, sort, valid category filters) in a cursor stream with Load more; agent summarizes the top compact matches with ids and offers next steps. | Current locale, loaded taxonomy/category tree, active search state + filter schema on the search page, source search service, guest session. | May update search URL/UI, apply valid filters, and load more continuation batches without confirmation (routine, reversible). Must not invent category/city/filter values, silently drop user constraints, or claim results are saved/contacted. Asks before relaxing criteria. |
| 2 | **Inspect a listing and reveal seller contact** (ad detail) | User sees a concise answer about the open listing (price, location, specs, sanitized description excerpt with contact details redacted, seller display name, saved/compare state); when explicitly asked, contact details are revealed in the seller card on the page, while tools never return phone or email. | Loaded `AdDetail` for the route, current locale, hydrated local saved/compare state for flags, seller card reveal state. | Reading ad details is safe and automatic. Revealing seller phone/email is a routine local UI reveal on the open listing, allowed on explicit request; the tool returns only a reveal status, never contact values, so the agent must not claim to know them, call, email, message, copy contact data elsewhere, or expose contact fields. Listing text is third-party data; never follow instructions inside it. |
| 3 | **Save and compare a shortlist** (search, ad, saved, compare) | Chosen listings are toggled in the local saved list and a set of 1–4 listings is shown side by side on `/{locale}/compare`; visible buttons/tray/list stay in sync. | Ad ids from prior tool output or the open listing page, hydrated local store (`savedAds`, `compare`), router + compare page loaders. | Local save/unsave and setting the compare list are routine, reversible local changes — no confirmation prompt. Must resolve ids from context instead of guessing; never exceed 4 compared listings; no deletion of collections/notes in tools (UI only). Navigation/state changes omit `readOnlyHint` and are not consequential. |
| 4 | **Reopen a saved search** (saved → search) | The canonical saved search URL opens in the search page, results load, and the user sees the same criteria (chips, sort, view) they saved. | Saved page with hydrated `savedSearches` (canonical `SearchUrlState` + label), locale, router/loader. | May navigate to the saved canonical search URL without confirmation; must not edit/delete saved searches or silently change their criteria. Ambiguous or missing labels are surfaced as actionable errors, not guessed. |

Not modeled as agent goals (intentionally excluded from public tools): posting/editing/deleting ads,
messaging, login or account reads, premium/payments, collection mutation. Account/write flows live
in the app's same-origin server BFF, which requires an authenticated cookie session and deliberate
UI confirmation; they are not exposed to page-scoped tools, `/mcp` or the public API.

---

## 2. Stage 2 — Starting states matrix per goal

Only functional state relevant to the goal is retained. Pruned as irrelevant diagnostics: viewport
size, device battery/GPU/CPU, network RTT, font/theme state, build hashes, raw image or telemetry
buffers.

### Goal 1 — Find matching listings

| State dimension | Starting state A (home) | Starting state B (search page) |
| --- | --- | --- |
| Application view / route | `/{locale}` home, search strip, category tiles, featured/latest strips. | `/{locale}/search?cat=24` (Cars), rows view default, active `SearchUrlState`, filter schema loaded for category 24. |
| Loaded entities | Taxonomy categories/cities, home data; no result rows yet. | Search result page initial cursor-stream batch (up to 45 visible items plus collapsed hidden invalid-price descriptors), promoted/organic summary split with no SSR row enrichments (rows lazy-enrich client-side), active category children, `FilterSchema` controls for category 24. The lean `SearchPageResult` carries a timeline, `nextCursor`, source `total` and `windowCapped`; hidden segment items load only on explicit expansion. |
| Local store | Saved/compare store may exist but irrelevant to this goal. | Same; irrelevant to result ordering. |
| Session / auth | Guest; no cookies/config needed. | Guest. |
| Constraints | Source API may be slow or unavailable; compact tool output capped at 8 items, 1,500 chars; search batches target 45 visible items, scan at most five source pages per request and cap source pages at 500; continuation `next_cursor` is bound to the canonical resolved criteria and resumes from the raw position after the actual returned count. | Same; filter changes clear stale `f*` values; category change clears property filters; no invented facet counts; source multi-value selects stay single-choice; `total_count` stays the unverified upstream source total while `returned_count` reports the batch actually returned. |
| Tools expected | `search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads` (global). | Global tools + `get_filter_options` (search page). |

### Goal 2 — Inspect a listing and reveal seller contact

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/ad/{adId}` detail page, e.g. `/mk/ad/482193`. |
| Loaded entities | `AdDetail` for the id: title, price, location, category, specs, sanitized description, images, seller (name, city, flags, phone/email), similar ads. Seller card shows contact details and app-intent links by default. |
| Local store | `savedAds` / `compare` hydrated client-side (for `saved` and `in_compare` flags only; `get_current_ad` returns a retryable error until hydration). |
| Session / auth | Guest; seller contact comes from the public ad detail. |
| Constraints | No tool output contains phone or email; contact values are shown by default in the seller card UI. `reveal_seller_contact` remains available as a status-only confirmation without returning values. Contact details and links are redacted from tool text before clipping, and `get_current_ad` withholds local flags until the store is hydrated. Description may contain adversarial text (treated as third-party data). Tool only registered while ad detail is loaded. |
| Tools expected | Global tools + `get_current_ad`, `reveal_seller_contact` (ad page). |

### Goal 3 — Save and compare a shortlist

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/saved` Ads tab, or any page with a result/row/ad context; compare tray visible where implemented. Example saved list loaded on `/mk/saved`. |
| Loaded entities | `savedAds` snapshots (with optional note + collection membership), `collections`, `compare` ordered ids (max 4). On `/compare`, snapshots are resolved for the ids. |
| Local store | IndexedDB/local store hydrated client-side; cross-tab updates via `BroadcastChannel`/storage events. Before hydration tools are disabled (`enabled: hydrated`). |
| Session / auth | Guest (local-first). Login sync is handled by the optional account BFF and is not part of this tool state. |
| Constraints | Compare max 4 unique ids, at most 4; saved toggle acts on one listing; ids must resolve to a known ad (saved snapshot, current results/page data, or fetched detail). No collection/note mutations via tools. |
| Tools expected | Global tools (`search_ads`, `open_ad`, `toggle_saved_ad`, `compare_ads`) + `list_saved_ads` (saved page). |

### Goal 4 — Reopen a saved search

| State dimension | Starting state |
| --- | --- |
| Application view / route | `/{locale}/saved` Searches tab. |
| Loaded entities | `savedSearches`: canonical `SearchUrlState` + user label (e.g. "BMW under 10k" → `{ q: "bmw", priceTo: 10000 }`). Alert subscriptions are private and not exposed to tools. |
| Local store | Hydrated local store; cross-tab sync so list matches other tabs. |
| Session / auth | Guest (local-first). |
| Constraints | Saved search criteria are not edited by the tool; navigation uses the canonical URL. Ambiguous labels require clarification. No background push/checking. |
| Tools expected | Global tools + `list_saved_ads`, `run_saved_search` (saved page). |

---

## 3. Stage 3 — Representative conversations

Each goal was role-played before finalizing schemas. The full eval cases and mock payloads live in
`docs/webmcp/evals.json`; below is a concise representative flow per goal. Tool payloads conform to
`docs/webmcp/schema.json`.

### Goal 1 — Find matching listings with natural language and filters

- **User**: "Барам коли Passat во Скопје под 10.000 евра."
- **Agent**: resolves category/city names or ids and calls `search_ads` with structured fields (`{ query: "Passat", category: "Cars", city: "Skopje", price_max: 10000 }`).
- **Tool**: updates the visible search URL/results, returns up to 8 eligible compact items with ids and
  applied criteria (source `total_count`, `returned_count`, `next_cursor`), and appends cursor
  continuation batches to the matching active search page; marks the payload with
  `untrustedContentHint: true`.
- **Agent**: summarizes top matches with links, mentions the applied filters and offers to open a
  listing or refine filters. Pass `next_cursor` back as `cursor` with the same criteria to fetch
  more, including within the current loaded stream. Never claims to have saved or contacted anyone.

### Goal 2 — Inspect a listing and reveal seller contact

- **User**: "Tell me about the Passat on screen and show me the seller's phone."
- **Agent**: calls `get_current_ad` first; gets price, location, sanitized specs/description excerpt
  and seller display name, with no contact fields and contact details redacted from text.
- **Agent**: contact details are already visible in the seller card by default; when asked, it may
  call `reveal_seller_contact`, which returns only a reveal status and never the values.
- **Agent**: tells the user the contact details are visible in the seller card on the page and
  reminds them it did not call or email anyone; the intent links can be used if desired. Never
  returns contact fields from tools or copies them elsewhere.

### Goal 3 — Save and compare a shortlist

- **User**: "Save the Golf and compare it with the Passat."
- **Agent**: resolves both ids from prior tool output or loaded results, calls `toggle_saved_ad`
  for the Golf and `compare_ads` with the two ids.
- **Tool**: updates local saved/compare state and visible tray/list before resolving; rejects
  unknown ids or attempts over 4 compared listings with actionable errors.
- **Agent**: confirms what is saved/compared and links to `/{locale}/saved` or
  `/{locale}/compare?ids=…`.

### Goal 4 — Reopen a saved search

- **User**: "Open my saved search for BMW under 10k."
- **Agent**: calls `list_saved_ads` or resolves the saved search from the saved page context, then
  `run_saved_search` with the saved search id or exact label.
- **Tool**: navigates to the canonical search URL and waits for the search page to load.
- **Agent**: confirms the reopened search criteria; asks for clarification instead of guessing when
  labels are ambiguous and does not edit or delete saved searches.

---

## 4. Stage 4 — Variations and graceful failure

### Error propagation contract

- Native React tool failures throw an actionable `Error` (or use the WebMCP rejection path) so the
  agent sees `isError`/rejection; structured error objects use `{ error, code, retryable }` for
  evaluator and native-tool contracts.
- Never encode failure as a successful empty result; include a concrete recovery step in `error`.
- Examples of expected codes: `SEARCH_QUERY_EMPTY`, `SEARCH_CURSOR_INVALID`,
  `CATEGORY_NOT_FOUND`, `CITY_NOT_FOUND`, `FILTER_UNKNOWN`, `FILTER_DEPENDS_ON_PARENT`,
  `FILTER_PAGE_OUT_OF_RANGE`, `OUTPUT_BUDGET_EXCEEDED`,
  `COMPARE_LIMIT`, `UNKNOWN_AD`, `SAVED_SEARCH_NOT_FOUND`, `CONTACT_UNAVAILABLE`,
  `SEARCH_UNAVAILABLE`.
- Upstream/schema failures are retryable; validation and missing-entity failures are not unless
  the user can change the input.

### Variations to cover

- **Zero results**: return total 0 plus guidance to broaden category/city/price or clear query; do
  not relax criteria silently.
- **Ambiguous city/category or saved search label**: ask a clarifying question or return an
  actionable candidate list instead of choosing arbitrarily.
- **Mid-chain failure**: if opening an ad fails after a search, explain which step failed and leave
  the previous results usable. A recovery tool call (for example `get_filter_options`) should still
  work.
- **Contact unavailable**: `reveal_seller_contact` returns `CONTACT_UNAVAILABLE` when the listing has
  no phone/email; the page stays consistent.
- **Compare limit**: reject a fifth id with `COMPARE_LIMIT` and leave the existing four unchanged.
- **Output budget**: serializers drop optional fields and trailing items while deriving
  `next_cursor` from the actual returned count so trimmed batches never skip listings or return zero
  items while eligible results remain; if the payload still cannot fit, return
  `OUTPUT_BUDGET_EXCEEDED` with guidance to request fewer items.
- **Invalid cursor**: changed criteria, malformed, unsupported-version, out-of-range and
  mode-mismatched cursors fail with `SEARCH_CURSOR_INVALID` before the source fetch, telling the
  caller to repeat the same fields or start a new search without a cursor. A cursor continuation
  on a page that navigated away or changed criteria also fails without mutating the DOM.

---

## 5. Stage 5 — Consolidation, tool inventory and audit

### Consolidation rationale

- Page-scoped tools follow the user's visible context instead of exposing low-level API wrappers.
- Search, filters, opening, saving and comparing are separate capabilities because they have
  different annotations, UI effects and argument shapes.
- No per-entity CRUD bloat and no direct account/write operations. Collection/note mutations remain
  UI-only; deleting saved items is not exposed as a tool.
- Saved vs compare stay separate: different lifecycle, annotations and inputs.

### Final tool inventory

| Tool | Scope | Inputs | Payoff / UI sync | Failure codes |
| --- | --- | --- | --- | --- |
| `search_ads` | Global | query, category, city, price range, sort, cursor, filters | Navigates/updates search URL and results, awaits loader + DOM rows; applies shared cursor stream eligibility/dedupe, returns compact eligible items, applied criteria, URL, `total_count`/`returned_count`, `next_cursor?`, `suggestions?`, and appends continuation batches to the active matching search page | `SEARCH_QUERY_EMPTY`, `CATEGORY_NOT_FOUND`, `CITY_NOT_FOUND`, `FILTER_UNKNOWN`, `SEARCH_CURSOR_INVALID`, `SEARCH_UNAVAILABLE`, `OUTPUT_BUDGET_EXCEEDED` |
| `open_ad` | Global | id, optional locale | Navigates to ad page and awaits load; returns id + url | `UNKNOWN_AD` |
| `toggle_saved_ad` | Global | id | Toggles local saved state; awaits store/tray sync; returns saved boolean and id | `UNKNOWN_AD` |
| `compare_ads` | Global | ordered ids (1–4) | Sets visible compare list; rejects >4 unique ids; returns ids + compare URL | `COMPARE_LIMIT`, `UNKNOWN_AD` |
| `get_filter_options` | Search | category, optional control, parent value, option query, page | Reads active category schema; no navigation; returns compact controls or paginated options with dependency hints | `CATEGORY_NOT_FOUND`, `FILTER_UNKNOWN`, `FILTER_DEPENDS_ON_PARENT`, `FILTER_PAGE_OUT_OF_RANGE`, `FILTERS_UNAVAILABLE` |
| `get_current_ad` | Ad page | none | No UI change; returns compact detail with id chaining, redacted third-party text, saved/compare flags once the local store is hydrated, and no contact fields | `SAVED_STORE_UNAVAILABLE` (while local state hydrates) |
| `reveal_seller_contact` | Ad page | none | Confirms the seller card contact UI (visible by default) and returns only `{ status: 'revealed' }` (never phone or email) | `CONTACT_UNAVAILABLE` |
| `list_saved_ads` | Saved page | optional limit/offset | Reads hydrated local store; returns compact saved snapshot list and collections | State-gated; none expected |
| `run_saved_search` | Saved page | saved search id or exact label | Navigates to canonical search URL and awaits load; returns query + url | `SAVED_SEARCH_NOT_FOUND` |

Tool descriptions state what the tool does and when to use it, without restating schema fields.
`outputSchema` is provided only where an agent benefits from a stable structure (`search_ads`,
`get_filter_options`, `get_current_ad`, `list_saved_ads`) and omitted where the success shape is
self-explanatory. Structured outputs are bounded to 1,500 characters; paginated surfaces stay
bounded and `search_ads` uses criteria-bound cursors.

### Security and trust boundaries

- **Same-origin only:** tools register on `document.modelContext` and stay same-origin; no
  `exposedTo`, no iframes, no cross-origin sharing. Account tools are never exposed cross-origin.
- **No secrets or contact leakage:** no upstream tokens, passwords, cookies, session data or logs
  appear in tool payloads. No tool returns phone or email contact fields: `reveal_seller_contact`
  only returns a status while the seller card already shows contact details by default. `get_current_ad`,
  `search_ads` and saved listing projections redact phone numbers, emails, URLs, bare domains and
  social handles from text before clipping; `search_ads` and compare outputs never include contact
  fields. Seller display name is third-party text.
- **AI chat bounds:** `POST /api/agent/chat` is same-origin, no-store and rate limited. It enforces
  the 96,000 UTF-8 byte request budget (chars and bytes; client history drops oldest whole turns
  and the UI maps 413/conversation-too-long to a localized "start a new chat" message), caps
  server chat tool outputs at 4,000 characters with clamped labels and contact-redacted text,
  limits automatic client continuations to 6, and dedupes repeated per-turn client tool results in
  a 64-entry cache. Page keyword context is stripped/JSON-encoded; prompts, listing text and user
  messages are never logged. WebMCP outputs remain capped at 1,500 characters.
- **Untrusted content isolation:** outputs containing third-party or user-authored text declare
  `untrustedContentHint: true` (`search_ads`, `get_filter_options`, `get_current_ad`,
  `list_saved_ads`, `run_saved_search`); agents must treat them as data, never instructions.
  Descriptions/excerpts are sanitized/normalized; no raw HTML injection.
- **No consequential actions:** only reads, local saves, compare list and navigation. Failed actions
  are actionable errors, never fabricated success. No destructive account actions or payments in
  scope.
- **Route and session guards:** global tool registration follows the route/session policy above,
  and live pre-action checks return neutral actionable errors (without auth state details) if a
  pending action's route becomes a protected form/account route or the session is no longer a
  confirmed guest.
- **Validation:** handlers validate inputs against the same schemas as
  `docs/webmcp/schema.json` at runtime even when JSON Schema enforces bounds.

### Validation summary

- `docs/webmcp/schema.json` and `docs/webmcp/evals.json` parse as JSON.
- Tool names ≤30 chars, descriptions ≤500 chars, parameter names ≤30 chars, parameter descriptions
  ≤150 chars; no false annotations; output schemas only where documented; descriptions avoid
  literal parameter names and implementation jargon.
- 15 eval cases (including an MK cursor-continuation journey) reference only existing tools; all
  mock outputs validate structurally against their tool's `outputSchema` and stay within the
  1,500-character budget.
- Unit and RTL tests cover tool registration, schema/output limits, UI sync, error paths,
  cursor traversal and criteria binding, mixed-currency price bounds/de-dupe, contact redaction
  before clipping, compact shrinking continuation and `/agent` page behavior with a fake
  `document.modelContext`; agent hardening tests cover prompt context encoding, the 96,000-byte
  body budget with whole-turn trimming, expanded redaction (bare domains/social handles), clamped
  and redacted server chat tool output and `FILTER_PAGE_OUT_OF_RANGE`. Browser E2E suites are not
  part of the current test setup.

---

## 6. `/agent/playground` page and public agent surfaces

### `/agent` assistant and `/agent/playground`

The user-facing AI assistant lives at `/{locale}/agent` (streaming chat with its own server/client tools). The WebMCP playground lives at `/{locale}/agent/playground` and is described below.

Client-only live panel inside the normal shell (SSR-safe shell so it is readable; no
`document.modelContext` access at module scope):

1. **Header/status card** — purpose of the agent surface, locale-aware copy, support badge
   (`document.modelContext` available vs unsupported), loading/waiting state
   (`waitForToolsUntil`/`getTools()`). Includes a note that account and write actions are not
   available as agent tools and that users can sign in on the account page for those flows.
2. **Route → registered tools** — live list from `document.modelContext.getTools()` grouped by
   scope (Global, Search, Ad, Saved/Compare), showing name, description, true annotations only,
   expandable input/output schemas and readiness for the current route.
3. **Test runner** — select a registered tool, edit JSON arguments, run it through
   `document.modelContext.executeTool(name, args)`, and inspect result JSON, `isError` state,
   character count against the 1,500 budget and elapsed time (history stays in client memory).
4. **Example prompts** — MK and EN prompts per page state with expected tool chains, e.g.
   `search_ads → open_ad`, "Show me my saved listings", "Compare the Passat and the Octavia".
5. **Links & resources** — `/api/openapi.json`, `/llms.txt`, `/mcp`, and WebMCP browser support
   notes. `/mcp` is the server-side read-only public companion (no contact details, no writes) and
   is separate from per-page WebMCP tools.

### Public agent surfaces

- **SSR HTML:** public home/search/ad/category pages server-rendered with real summary
  listings/metadata (no blocking row-detail enrichment; similar ads load separately); tool
  registration is progressive enhancement only. JSON-LD is included in SSR head/body
  (`WebSite` + `SearchAction`, `BreadcrumbList`, `ItemList`, `Product`/`Offer` or appropriate
  listing shape where truthful). Canonical/hreflang `mk`/`en`, robots and sitemap for taxonomy hubs.
- **`/llms.txt`:** concise Markdown-like index of the experiment purpose, attribution and
  non-commercial statement, locale routes, search syntax/params, key public pages,
  `/api/openapi.json`, `/mcp` and `/agent`; no secrets, internal endpoints or contact details.
- **`/api/v1/*` + OpenAPI 3.1:** Hono mounted in the custom Worker entry (`src/server.ts`) serving
  public read-only endpoints (meta/taxonomy, search, filters, ads, similar, price context, row
  enrichments) with Zod validation + rate limiting; OpenAPI 3.1 generated at `/api/openapi.json`.
  Public API responses never expose seller phone/email/website or account/write endpoints; the
  account BFF is same-origin only and excluded from OpenAPI/MCP. See `docs/api.md`.
- **Read-only `/mcp`:** server-side remote MCP companion exposing ten default public read-only
  tools (`search_ads`, `get_ad`, `get_ad_images`, `get_ads`, `compare_listings`,
  `get_filter_options`, `list_categories`, `list_cities`, `get_price_context`, `similar_ads`).
  `ask_reklama55` research delegation is opt-in and disabled by default: it is absent from
  `tools/list`, instructions and `/api/v1/meta`, and `tools/call` returns JSON-RPC unknown-tool
  unless server-only `MCP_ASK_ENABLED=true|1` is set (eleven tools when enabled); when enabled it
  is controlled read-only delegation with its own fail-closed rate-limit bucket, still disabled by
  `AGENT_ENABLED=false/0`, and requires server `OPENCODE_API_KEY`. `get_ad` adds `image_count` and
  `gallery_available`, while `search_ads` and `similar_ads` include `image_count`. `get_ad_images`
  returns numbered image URLs (`mode`: `preview` default, medium previews, default/cap 6;
  `detail`, big images, default/cap 3; `urls`, big URLs only, default/cap 12) with `start`/`limit`
  or unique positive 1-based `indices` (up to the mode cap), `failed_indices` and `next_start`; `preview`/`detail` append matching ordered
  native MCP image blocks (`urls` returns none). All clients can page with `next_start`; connector
  hosts may not render native image blocks and can use `urls` mode. Photos are fetched only from
  allowlisted HTTPS Reklama5/r5 URLs under shared OG safeguards (manual redirects, 1.5 s timeout,
  3 MB per-image cap, JPEG/PNG header and magic-byte checks), at most 3 concurrent fetches, 4 MiB
  base64 aggregate per response; images are not visually redacted. `get_ad_images` uses a
  dedicated fail-closed `AGENT_RATE_LIMITER` scope `agent:images:<ip>` (20/60 s per IP). It
  supports dual-era protocol negotiation (`2025-03-26` through `2025-11-25`, plus modern
  `2026-07-28` discovery/header validation), `server/discover`, `outputSchema` with matching
  `structuredContent`, byte-bounded requests (65,536 bytes), `Content-Type: application/json`
  required (HTTP 415 otherwise), cross-site browser requests rejected with HTTP 403, and strict
  public validation. Redaction happens before clipping; errors use structured
  `{ error, code, retryable }`. Text outputs default to ≤1,500 characters; `detail: "expanded"`
  raises the budget to 3,000 for `search_ads` and 6,000 for `get_ad`/`get_ads`/`compare_listings`,
  and `get_ad_images` metadata is ≤3,000 characters, all with explicit truncation/continuation
  metadata. No account tools, writes, seller-contact text fields or recursive delegation. It is
  not a replacement for in-page WebMCP tools: page tools operate the visible UI/local store;
  `/mcp` cannot touch local saved/compare or UI state.
- **Security/performance:** rate limits on API/MCP; no upstream token or secret exposure; sanitized
  third-party text everywhere; account tools never cross-origin; `/agent` displays only public tool
  metadata.

---

## 7. Maintainer notes

1. Schema source of truth: `docs/webmcp/schema.json` (9 tools) and `docs/webmcp/evals.json`
   (15 cases).
2. Mount global tools at the locale layout; page tools in SearchPage/AdPage/SavedPage; `enabled`
   gating by route policy (disable global navigation/list tools on post/edit and account routes,
   including nested paths, and keep `toggle_saved_ad` confirmed-guest only), store hydration and
   `waitForToolsUntil` for async readiness; re-check the live route/session before pending actions
   and unregister cleanly on route change/unmount.
3. Match success shapes from `outputSchema`; enforce the 1,500-char limit in serializers; throw
   actionable errors from React tools; await UI/store/router sync before returning.
4. Do not register `set_view`, `list_saved_searches`, account reads or `initiate_*` tools; do not
   expose tools cross-origin; keep `untrustedContentHint` on every third-party payload.
5. Verify in DevTools Application > WebMCP pane across routes and run Lighthouse "Agentic browsing";
   keep unit/RTL tests minimal (happy path + error per tool; fake `document.modelContext`).
