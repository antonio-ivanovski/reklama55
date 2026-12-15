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
