# Design direction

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

- Display / logo / hero: **Unbounded** (Cyrillic + Latin, self-hosted via `@fontsource-variable/unbounded`).
- UI / body / prices: **Onest** (Cyrillic + Latin, self-hosted via `@fontsource-variable/onest`), tabular numerals for prices.
- Labels/eyebrows: Onest 700 uppercase, wide tracking, used sparingly and only when they name real structure.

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

UI glyphs use one icon family — **`lucide-react`** — alongside self-hosted custom category illustrations, monochrome brand marks, the brand glyph and real app icons. No emoji in UI chrome.

### Visual asset system

- **Category illustrations:** `CategoryVisual` (`src/components/CategoryVisual.tsx`) resolves `getCategoryIllustrationSlug` (`src/lib/category-visuals.ts`, 57 mapped upstream category IDs — 26 top-level + key subcategories) to self-hosted SVGs in `public/illustrations/categories/<slug>.svg`; unmapped long-tail categories fall back to `CategoryIcon`/`categoryIconFor`. Art direction: `viewBox="0 0 64 64"`, transparent background, bold ink outline `#101417` (`stroke-width` 2.5, round caps/joins), flat fills only from the five poster tones + white/cobalt/signal/ink, 2–4 fills, subject + one supporting prop, no text/gradients/filters/rasters, < 4 KB each, readable at 32–56px. Every mapped slug must have a file.
- **Brand marks:** `BrandLogo` (`src/components/BrandLogo.tsx`) resolves `brandLogoSlug` (`src/lib/brand-logos.ts`) for upstream brand-option labels and aliases (e.g. `VW Volkswagen` → `volkswagen`, `Mercedes-Benz` → `mercedes`, `Apple ( iPhone)` → `apple`) to self-hosted monochrome SVGs in `public/logos/brands/<slug>.svg` (Simple Icons CC0 subset; attribution and nominative-use note in `THIRD_PARTY_NOTICES.md`). Rendered as a `currentColor` CSS mask so marks inherit ink/context tone; unmatched brands render a two-letter monogram tile. Never fetch brand logos at runtime; do not invent “popular” brand ordering or counts.
- **Car body types and swatches:** 9 side-profile ink silhouettes (`public/illustrations/body-types/{city,hatchback,sedan,estate,minivan,suv,convertible,coupe,other}.svg`, `viewBox="0 0 96 56"`) via `bodyTypeIllustrationUrl`; fuel chips use Lucide glyphs (`fuelVisualKey`); paint/colour options render small swatches (`colorSwatchHex`).

### Category navigation, hero filters and compact tiles

- **Home tiles:** compact pastel poster tiles (min-height 104–112px, 5 columns at desktop, 4/3/2 responsive, 44px illustration tile, 13–14px label) for all 15 curated categories; a collapsed disclosure below expands the remaining 11 top-level categories in the same grid (`AllCategoriesGrid`). Richness comes from the custom illustration, tone block, ring motif and hover arrow — not extra chrome.
- **BrowseRail top row:** search pages show a `BrowseRail` spanning the full content width above the results/sidebar grid, replacing subcategory chips in the sidebar and mobile strip. No active category → top-level category tiles; active category → sibling tabs at the current level (active tile butter/ink) with a leading “Сите/All” parent tile and, when the active category has children, a child tile row. Horizontal scroll-snap rows with hidden scrollbars.
- **Hero quick filters:** `heroFiltersFor` (`src/lib/filter-heroes.ts`) promotes configured schema controls for 18 category IDs into compact rows under the rail: cars → body-type silhouette tiles, brand logo chip row and fuel chips; motorcycles → type + brand; real estate → home/apartment type + condition; phones/laptops/tablets/TVs/cameras → brand logo row + key spec chips; fashion → type + colour swatches; bicycles → type + wheel size; jobs → job field chips. Every row uses the same pattern: leading „Сите/All“ chip + horizontal scroll-snap chips in upstream schema order. Brand rows show `BrandLogo` marks/monograms and add an inline search trigger on the section heading that filters the chips in place (no popover or result grid); the selected chip scrolls into view. Options always come from the live schema as SSR `<Link>` toggles (selected state, `aria-current`, clears dependent values, no counts). Never invent facet counts or options; schema-less branches show category tiles only.
- **Listing and price cues:** price-per-m² line on property rows/cards/ad pages when area is parseable; `HandCoins` icon for negotiable prices; “Ново денес / New today” chip for listings under 24h (when upstream `isNew` is absent); video badge and source-report link on ad pages; price-context card with median/range/sample size and caveat; €/MKD segmented toggle in header (persisted locally, pegged 61.5, converted values prefixed `≈`).

### Icon system

- **Categories:** `CategoryIcon` (`src/components/CategoryIcon.tsx`) renders the `CategoryIconName` set (~47 Lucide glyphs: cars, real estate, tech, home, jobs, services, etc.) over the five poster tones (`butter`, `sky`, `mint`, `peach`, `lilac`). `categoryIconFor(categoryId, title)` (`src/lib/catalog.ts`) maps curated category ids and MK/EN title keywords to `{ icon, tone }`. `CategoryIconTile` draws the compact rounded tinted tile used in lists, chips, pickers and rows.
- **Filters:** `filterIconFor(control)` (`src/components/FilterIcon.tsx`) maps filter labels/keys (MK + EN + property key) to a Lucide icon and tone (brand/model, year, mileage, power, fuel, transmission, color, emissions, area, rooms, floor, heating, condition, tech specs, parking, etc.), with generic fallbacks (`ArrowDownUp` for ranges, `SlidersHorizontal` for unknown). `FilterIconChip`, `FilterIcon`, and `FilterIconTile` are the shared renderers.
- **Specs:** `src/lib/spec-presentation.ts` maps known property titles/ids and units to `SpecIconName` + `SpecTone` (calendar for year, gauge for km, zap for power, fuel, cog for transmission, ruler for area, door/bed for rooms, layers for floor, flame for heating, sparkles for condition, palette + color swatch for color, cpu/memory/hard-drive for tech, tag fallback). `SpecPills` renders primary pills + `+N` popover on rows; `SpecGrid` renders the icon-tile rich grid on ad detail. Both use the same presentation model.
- **Brand & app icons:** `BrandMark` + `BrandGlyph` (`src/components/BrandMark.tsx`) are the text wordmark and the rounded cobalt "55" tag glyph (decorative, `aria-hidden`). PWA/app icons are real PNGs under `public/icons/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `badge-72.png`) plus `public/icons/icon.svg` and `public/favicon.svg`, referenced from `public/manifest.webmanifest` and root meta.
- **Seller logos:** `SellerContactCard` shows the allowlisted seller `logoUrl` image when available and falls back to two-letter initials in a tinted tile if the logo is missing or fails to load (no broken-image state).
- **Shell & actions:** header/footer/mobile menu, home, search, filter sheet, rows/cards, ad page, saved, compare, account, agent, state panels, PWA controls and empty/error states all use the same Lucide stroke style at consistent sizes.

### Icon rules

- Decorative icons are `aria-hidden="true"`; icons are never the sole carrier of meaning (pair with text or an accessible label).
- Icon-only buttons require `aria-label`; hit targets stay at least 44px on touch.
- Sizes stay in the consistent range (`size-3.5` to `size-5`, hero/empty-state glyphs in tinted tiles); tinted tiles use semantic poster token classes, not arbitrary colors.
- Keep stroke weight consistent (`strokeWidth={1.75}`–`2`), no mixing icon sets, no emoji, no raw SVGs in feature code unless they are the brand/app assets.
- New category/filter/spec mappings go in `src/lib/catalog.ts`, `src/components/FilterIcon.tsx`, or `src/lib/spec-presentation.ts` so every surface stays consistent.
- Icon-rich surfaces map: shell (`SiteHeader`, `SiteFooter`), home tiles/strips, search header + filter controls/sheet + active chips, `ListingRow`/`AdCard`/`RowGallery`/`SpecPills`, ad page (`SpecGrid`, seller card, actions), saved tabs/toolbar, compare table/tray, account gate tiers, agent playground status/tools, and state panels.
