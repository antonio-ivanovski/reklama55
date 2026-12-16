# Design direction

This document describes the visual direction explored by reklama55, an independent,
non-commercial experiment using listing data from Reklama5. It is not affiliated with, sponsored
by, or endorsed by Reklama5; see [`NOTICE.md`](../NOTICE.md).

## Concept: "Bazaar tags, civic clarity"

A classifieds product should feel like a living local market, not a generic SaaS dashboard. The memorable device is the **price tag**: a bold, slightly rotated sticker pinned to listing photos, like handwritten tags at a market stall. Everything around it stays calm, legible, and fast.

## Tokens (initial)

| Role | Value | Notes |
| --- | --- | --- |
| Canvas | `#F2F4EF` | Cool mist paper, not warm cream |
| Surface | `#FFFFFF` | Cards, sheets |
| Ink | `#101417` | Primary text and sticker outlines |
| Muted | `#5B6562` | Secondary text |
| Border | `#D7DED8` | Hairlines |
| Cobalt | `#1F49FF` | Brand/navigation/links/focus |
| Signal | `#FF5A2A` | Price stickers, primary flash, promoted stamp |
| Butter | `#FFD43B` | Highlights, saved state, category blocks |
| Success | `#0E8F62` | Verified / success |
| Danger | `#D92D20` | Errors / destructive |

Category accents use soft poster blocks: butter, sky `#B9D8FF`, mint `#BFEAD5`, peach `#FFC9AE`, lilac `#D8CCFF`.

## Typography

- Display / hero: **Unbounded** (Cyrillic + Latin, self-hosted via `@fontsource-variable/unbounded`). The wordmark is custom vector lettering.
- UI / body / prices: **Onest** (Cyrillic + Latin, self-hosted via `@fontsource-variable/onest`), tabular numerals for prices.
- Labels/eyebrows: Onest 700 uppercase, wide tracking, used sparingly and only when they name real structure.

## Double Five — Пет пет

The two fives recall adjacent phone-number slips on a neighborhood noticeboard. Each has a broad, diagonally cut top and a round bowl. The second hangs three units lower on a 45-unit grid, with a further small pull on hover when motion is enabled. Keep the pair together, with no enclosing price tag. The footer echoes the perforation above „Се бара. Се наоѓа.“ / “Wanted. Found.”

Use the ink lowercase lettering and cobalt numerals as a single wordmark, or print the whole mark in ink. At very narrow widths use just the pair. App icons reverse the pair to butter on cobalt; the small favicon opens the gap between digits and the maskable icon gives them extra clear space.

## Signature and layout

- Price tag: rotated `-2deg` sticker overlapping the image edge, 2px ink border, offset hard shadow, thick price numerals. Promoted items get a separate stamp label, never disguised as organic ranking.
- Search strip: one bold bar with category + location segments and a cobalt search action; on submit, recognized criteria become removable chips.
- Cards are photography-first; mobile gets full-bleed cards with a floating save button and sticky ad action bar.
- No purple gradients, no glassmorphism, no generic three-feature marketing row, no dense newspaper columns, no warm cream + serif + terracotta default.

## Mobile vs desktop

- Shared tokens and primitives, different compositions: bottom tab bar + bottom sheets + sticky CTA on mobile; persistent search header + filter rail + grid + keyboard shortcuts on desktop.
- Motion: one purposeful moment — tag settle/hover and result reveal — with `prefers-reduced-motion` respected.

## Copy rules

- Macedonian default, English secondary. Verbs say what happens: „Зачувај оглас“, „Побарај“, „Прикажи резултати“.
- Errors explain what failed and the next action. Empty states offer a way forward.
- Ad content remains in its source language and is treated as untrusted third-party text.

## Iconography and logos

App chrome uses one icon family — **`lucide-react`** — for functional UI/status glyphs (arrows, chevrons, close, shell actions, view/sort controls, PWA, utility annotations). Content iconography (categories, subcategories, body types, hero-option chips, filter subjects, spec subjects) uses one self-hosted custom ink+tone SVG family, so adjacent content chips never mix icon languages. Brand marks, the brand glyph and real app icons remain their own official assets. No emoji anywhere in UI chrome.

### Visual asset system

- **Category illustrations (full taxonomy coverage):** `CategoryVisual` / `CategoryVisualTile` (`src/components/CategoryVisual.tsx`) resolve any upstream category through `getCategoryIllustrationSlug` (`src/lib/category-visuals.ts`) and the generated manifest `CATEGORY_ICON_SLUGS` (`src/lib/category-icon-map.ts`, all 1,440 nodes of the 2026-12-16 live taxonomy: 26 level-1, 356 level-2, 863 level-3, 195 level-4). Every level-1 and level-2 category owns one dedicated SVG (`CATEGORY_PRIMARY_SLUGS`, **382 files** in `public/illustrations/categories/<slug>.svg`); level-3/4 nodes map to the closest same-family glyph by ancestor inheritance with reviewed semantic overrides (for example cross-category book subcategories). New/unknown upstream IDs use same-family keyword rules and finally `other.svg` — never a Lucide fallback and never emoji. Art direction: `viewBox="0 0 64 64"`, transparent background, ink `#101417` with bold outlines/strokes (2.5, round caps/joins), flat fills from the family palette (`#FFFFFF`, butter `#FFD43B`, sky `#B9D8FF`, mint `#BFEAD5`, coral/signal `#FF5A2A`, peach `#FFC9AE`, lilac `#D8CCFF`), one main subject + at most two props, no text/gradients/filters/rasters, < 4 KB each, readable from 16–20 px up. All files are validated by `test/visual-assets.test.ts` (exact directory coverage, palette, viewBox, size limit, forbidden markup). The first 96 assets (vehicles, property, home, fashion/phones/computers/TV) began as concept contact sheets and were traced into clean vector SVGs; the remaining taxonomy and subject glyphs were authored directly as vector SVGs in batches to the same rules.
- **Subject glyphs:** `SubjectVisual` (`src/components/SubjectVisual.tsx`) renders `SUBJECT_ICON_SLUGS` (`src/lib/subject-icons.ts`, **99 SVGs** in `public/illustrations/subjects/<slug>.svg`): the 35 core filter/spec subjects, 5 fuel variants, 8 motorcycle types, 7 home types, 3 property conditions, 3 land types, 2 bike types, 8 extras (`search`, `resolution`, `person`, `education`, `license`, `languages`, `laptop`, `all-categories`), plus 28 value-aware subjects: `gearbox-manual`, `gearbox-auto`, `drivetrain`, `doors`, `wheel`, `weight`; `lift`, `balcony`, `document`, `dimensions`, `volume`, `energy-class`; `gpu`, `battery`, `panel-type`, `network`; `size`, `material`, `movement`, `age`; `employment`, `experience`, `remote`, `schedule`; `condition-new`, `hours`, `paw`, `lens`.
- **Brand marks:** `BrandLogo` (`src/components/BrandLogo.tsx`) resolves `brandLogoSlug` (`src/lib/brand-logos.ts`) for upstream brand-option labels and aliases (e.g. `VW Volkswagen` → `volkswagen`, `Mercedes-Benz` → `mercedes`, `Apple ( iPhone)` → `apple`) to self-hosted monochrome SVGs in `public/logos/brands/<slug>.svg` (Simple Icons CC0 subset; attribution and nominative-use note in `THIRD_PARTY_NOTICES.md`). Rendered as a `currentColor` CSS mask so marks inherit ink/context tone; unmatched brands render a two-letter monogram tile. Never fetch brand logos at runtime. Editorial ordering priors (`src/lib/ordering.ts`) may put a curated popular tier first on brand chip rows, but counts or popularity statistics are never fabricated or displayed.
- **Body types and swatches:** 9 redesigned side-profile ink silhouettes (`public/illustrations/body-types/{city,hatchback,sedan,estate,minivan,suv,convertible,coupe,other}.svg`, `viewBox="0 0 96 56"`) with unmistakable proportions: short single-window city car, 5-door hatchback with steep tailgate, three-box sedan with trunk deck, long-roof estate, tall one-box minivan, high-clearance boxy SUV with roof rails, open-top convertible, low fastback coupe, and Other with a question-mark cutout. Rendered at 48×28 in body chips via `bodyTypeIllustrationUrl`. Fuel chips use `SubjectVisual` (`fuelVisualKey` → `fuelSubjectIcon`); paint/colour options render small swatches (`colorSwatchHex`).

### Category navigation, hero filters and compact tiles

- **Home tiles:** compact pastel poster tiles (min-height 104–112px, 5 columns at desktop, 4/3/2 responsive, 44px illustration tile, 13–14px label) for all 15 curated categories; a collapsed disclosure below expands the remaining 11 top-level categories in the same grid (`AllCategoriesGrid`). Richness comes from the custom illustration, tone block, ring motif and hover arrow — not extra chrome.
- **BrowseRail top row:** search pages show a `BrowseRail` spanning the full content width above the results/sidebar grid, replacing subcategory chips in the sidebar and mobile strip. No active category → top-level category tiles; active category → sibling tabs at the current level (active tile butter/ink) with a leading “Сите/All” parent tile (custom `all-categories` glyph) and, when the active category has children, a child tile row. Every category tile uses `CategoryVisual`; horizontal scroll-snap rows with hidden scrollbars.
- **Ordering priors:** `src/lib/ordering.ts` + `src/lib/ordering-priors.ts` apply deterministic editorial ordering on every category/filter surface (100% static, locale-independent, no personalization or extra upstream calls): curated top-level order (`CURATED_CATEGORIES`), curated level-2 family order per main branch, „Останато/делови/опрема/other/parts/accessories“ demoted to the end of long-tail sibling/option lists, curated per-category filter-control priority and primary grouping, logical order for closed option sets (fuel, body, gearbox, condition, furnishing, heating, land/apartment/home/bike types, colours, emission class), and brand/manufacturer chip rows with a small editorial popular tier followed by alphabetical order (comboboxes keep upstream/numeric order). Upstream `rank` is only the final deterministic tiebreak. Picker/index lists follow the ordered category tree pre-order; search suggestions keep match-score first with prior order as tiebreak. Ordering priors are never presented as counts or market statistics.
- **Hero quick filters:** `heroFiltersFor` (`src/lib/filter-heroes.ts`) promotes configured schema controls for 18 category IDs into compact rows under the rail: cars → redesigned body-type silhouette tiles, brand logo chip row and custom fuel-icon chips; motorcycles → type chips (with custom motorcycle-type glyphs) + brand; real estate → home/apartment type + condition chips with custom glyphs; phones/laptops/tablets/TVs/cameras → brand logo row + key spec chips; fashion → type + colour swatches; bicycles → type (custom bike glyphs) + wheel size; jobs → job field chips. Every row uses the same pattern: leading „Сите/All“ chip + horizontal scroll-snap chips in the normalized schema's editorial/semantic order. Brand rows show `BrandLogo` marks/monograms and add an inline search trigger on the section heading that filters the chips in place (no popover or result grid); the selected chip scrolls into view. Options always come from the live schema as SSR `<Link>` toggles (selected state, `aria-current`, clears dependent values, no counts). Never invent facet counts or options; schema-less branches show category tiles only. Icon-bearing option chips use the butter active state so full-color glyphs stay legible; unmapped option rows (numeric sizes, brands, long type lists) stay clean text chips.
- **Listing and price cues:** price-per-m² line on property rows/cards/ad pages when area is parseable; distinct stamp silhouettes for promoted, urgent, new/new today, company and computed price-drop percentage; negotiable price tags use a dashed edge (`HandCoins`), fixed tags stay solid butter/stamp; video badge and source-report link on ad pages; price-context card with median/range/sample size and caveat; €/MKD segmented toggle in header (persisted locally, pegged 61.5, converted values prefixed `≈`).

### Icon system

- **Categories:** every category surface renders `CategoryVisual` / `CategoryVisualTile`: home tiles, AllCategoriesGrid, BrowseRail sibling/child/parent tiles, CategoryPicker trigger/listbox, SearchStrip category suggestions, search header/breadcrumb/active chips, category and brand hubs, `ListingRow`, `AdCard`, `AdPage`, saved ads/searches and footer category links. `categoryIconFor(...).tone` remains only as deterministic poster-tile tone metadata; the old Lucide `CategoryIcon` component was removed.
- **Filters:** `filterIconFor(control)` (`src/components/FilterIcon.tsx`) resolves labels/keys (MK + EN) to `{ slug, tone }` subject glyphs. Specific technical tokens win before generic "модел"/"големина"/"тип" rules; `f185` ("Големина" TV size) maps to `screen`; job controls map to `person`, `education`, `license`, `languages` and `laptop`. `FilterIconChip`, `FilterIcon` and `FilterIconTile` render `SubjectVisual`; `FilterForm` core fields use the `search`, `map-pin` and `price` subjects. Unknown controls fall back to the family `unknown` sliders glyph, ranges to `range`.
- **Spec badges — identity lines + visual tiles:** `src/lib/spec-presentation.ts` classifies upstream field labels into semantic descriptors (`brand`, `model`, `body`, `fuel`, `transmission`, `floor`, `condition`, `storage`, `screen`, `employment`, …), and `src/lib/spec-visuals.ts` turns each value into a **value portrait** with category-family profiles (`specFamilyFor` from taxonomy slugs): brand → `BrandLogo`; car body → 96×56 silhouette; fuel → that fuel's glyph; transmission → H-gate/automatic glyph; colour/material → real swatch; floor → level stack; rooms/bathrooms/seats → truthful tallies; year/odometer/storage/diagonal/size/registration/stamp frames; unrecognized values stay honest text tiles (no fabricated gauges). Cards show an identity line (logo + brand/model, or property type · rooms · area, or land type · plot) followed by compact visual tiles in profile priority order. `SpecTiles` renders wrapping tiles with a `+N` visual passport; `SpecGrid` on ad detail and `ComparePage` descriptor icons reuse the same descriptors/glyphs. Every visible row/grid/home/hub/related card shares the visibility-driven lazy enrichment batcher (`RowEnrichmentProvider`, SSR preload stays on search). Status badges use distinct stamp silhouettes (`AdStatusStamps`), price tags get a dashed negotiable edge (`AdPriceTag`), and discounts show a computed whole-percent chip from the previous price.
- **Hero options:** `heroOptionIcon` (`src/lib/filter-heroes.ts`) attaches `icon` slugs to mapped schema options; `BrowseRail` renders those chips and fuel chips with `SubjectVisual`, body options with body-type silhouettes, brand options with `BrandLogo`, and colour options with swatches.
- **Brand & app icons:** `BrandMark` + `BrandGlyph` (`src/components/BrandMark.tsx`) supply the vector wordmark and Double Five (decorative, `aria-hidden`, with a localized home link label). Keep `public/icons/wordmark.svg` for the offline page and `public/icons/icon.svg` in sync. PWA/app icons are PNGs under `public/icons/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `badge-72.png`); the browser uses `public/favicon.svg`.
- **Seller logos:** `SellerContactCard` shows the allowlisted seller `logoUrl` image when available and falls back to two-letter initials in a tinted tile if the logo is missing or fails to load (no broken-image state).
- **Shell & actions:** header/footer/mobile menu, home, search, filter sheet, rows/cards, ad page, saved, compare, account, agent, state panels, PWA controls and empty/error states keep the same Lucide stroke style at consistent sizes for functional/status glyphs.

### Icon rules

- Decorative icons are `aria-hidden="true"`; icons are never the sole carrier of meaning (pair with text or an accessible label). Custom illustration `<img>` elements also carry `alt=""`, `aria-hidden="true"` and non-draggable/select-none classes.
- Icon-only buttons require `aria-label`; hit targets stay at least 44px on touch.
- **Do not mix content icon languages:** categories, subcategories, body types, hero-option chips, filter subjects and spec subjects go through `CategoryVisual`/`CategoryVisualTile`/`SubjectVisual` (or `FilterIcon*` wrappers). Lucide is reserved for functional UI chrome/status/utility glyphs (arrows, chevrons, close, shell actions, view/sort toggles, PWA, occasional listing-fact icons). No emoji, no raw inline SVGs in feature code except brand/app assets.
- Content visual sizes use the shared scales: category `2xs` (16px inline) → `xs` (20px tiles) → `sm` (24px chips) → `md` (32px) → `lg` (44px home tiles) → `xl` (64px); subject `2xs` (16px inline/filter tiles) → `xs` (20px chips/tiles) → `sm`+ for larger contexts. Tinted tiles use semantic poster token classes, never arbitrary colors.
- The 3-5 range / `strokeWidth={1.75}`–`2` rules apply to Lucide chrome icons; custom SVG assets enforce their own validator rules (64×64 / 96×56 viewBox, family palette only, strokes ≥ 2, < 4 KB, no text/gradients/filters/rasters).
- New taxonomy nodes need a regenerated `src/lib/category-icon-map.ts` + one SVG per new level-1/2 slug (reuse family keyword rules / `other.svg` only as fallback for unknown upstream nodes). New subject glyphs are added to `src/lib/subject-icons.ts`, `public/illustrations/subjects/<slug>.svg`, and `test/visual-assets.test.ts`. New spec descriptors/visual resolvers/profile priorities go in `src/lib/spec-presentation.ts` / `src/lib/spec-visuals.ts` (and `SPEC_SUBJECT`), so every surface stays consistent.
- Icon-rich surfaces map: shell (`SiteHeader`, `SiteFooter`), home tiles/strips, search header + BrowseRail + hero rows + filter controls/sheet + active chips, `ListingRow`/`AdCard`/`RowGallery`/`SpecTiles`/`SpecGrid`/`SpecIdentityLine`, ad page (`SpecGrid`, seller card, actions), saved tabs/toolbar, compare table/tray, category/brand hubs, account auth panel/dashboard tabs/posting wizard, agent playground status/tools, and state panels.
