import { Link } from '@tanstack/react-router'
import {
  ChevronDown,
  Droplet,
  Flame,
  Fuel,
  Layers,
  Leaf,
  PlugZap,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { bodyTypeIllustrationUrl, CategoryVisual } from '#/components/CategoryVisual'
import { FilterIconTile } from '#/components/FilterIcon'
import {
  categoryBreadcrumb,
  categoryChildren,
  categoryOptionLabel,
  topLevelCategories,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Category, Locale, Taxonomy } from '#/lib/domain'
import {
  carBodyVariant,
  colorSwatchHex,
  heroFiltersFor,
  type HeroFilter,
  type HeroFilterOption,
} from '#/lib/filter-heroes'
import {
  filterControlLabel,
  filterOptionLabel,
  removeFilterFromState,
  toggleSelectFilterState,
  type FilterSchema,
} from '#/lib/filters'
import { extractFilters, withoutPropertyFilters, type SearchUrlState } from '#/lib/search-params'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

interface BrowseRailProps {
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
  schema: FilterSchema
}

const SCROLL_ROW_CLASS =
  'flex snap-x gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

const CHIP_BASE_CLASS =
  'border-line bg-surface text-ink hover:border-ink inline-flex h-9 shrink-0 snap-start items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold whitespace-nowrap transition-colors'

const CHIP_SELECTED_INK_CLASS = 'border-ink bg-ink text-surface shadow-tag'

const CHIP_SELECTED_BUTTER_CLASS = 'border-ink bg-butter text-ink shadow-tag'

const BODY_TILE_BASE_CLASS =
  'border-line bg-surface text-ink hover:border-ink inline-flex h-11 shrink-0 snap-start items-center gap-2 rounded-2xl border px-2.5 pr-3.5 text-[13px] font-bold whitespace-nowrap transition-colors'

const FUEL_ICONS: Record<string, LucideIcon> = {
  electric: PlugZap,
  hybrid: Leaf,
  petrol: Fuel,
  diesel: Droplet,
  lpg: Flame,
  other: Fuel,
}

function categoryLinkState(base: SearchUrlState, categoryId: number): SearchUrlState {
  const next = withoutPropertyFilters(base)
  delete next.page
  next.cat = categoryId
  return next
}

function allLabel(locale: Locale): string {
  return locale === 'mk' ? 'Сите' : 'All'
}

function fallbackLang(fallback: boolean, locale: Locale): 'mk' | undefined {
  return fallback && locale === 'en' ? 'mk' : undefined
}

function CategoryTile({
  category,
  locale,
  state,
  active = false,
}: {
  category: Category
  locale: Locale
  state: SearchUrlState
  active?: boolean
}) {
  const label = categoryOptionLabel(locale, category)
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={categoryLinkState(state, category.id)}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex shrink-0 snap-start items-center gap-2 rounded-full border px-2.5 py-1.5 pr-3.5 text-[13px] font-bold whitespace-nowrap transition-colors',
        active
          ? 'border-ink bg-butter text-ink shadow-tag'
          : 'border-line bg-surface text-ink hover:border-ink',
      )}
    >
      <CategoryVisual categoryId={category.id} title={category.title} size="sm" />
      <span className="max-w-[24ch] truncate">{label}</span>
    </Link>
  )
}

function ParentTile({
  locale,
  state,
  parentId,
  parent,
}: {
  locale: Locale
  state: SearchUrlState
  parentId: number
  parent: Category | null
}) {
  const parentLabel = parent ? categoryOptionLabel(locale, parent) : null
  const label = allLabel(locale)
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={categoryLinkState(state, parentId)}
      aria-label={parentLabel ? `${label} — ${parentLabel}` : label}
      className="border-line bg-canvas text-ink hover:border-ink inline-flex shrink-0 snap-start items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-bold whitespace-nowrap transition-colors"
    >
      <Layers aria-hidden="true" className="text-ink/65 size-4 shrink-0" />
      {label}
    </Link>
  )
}

function HeroLabelRow({
  hero,
  locale,
  titleId,
}: {
  hero: HeroFilter
  locale: Locale
  titleId: string
}) {
  const label = filterControlLabel(hero, locale)
  return (
    <h2
      id={titleId}
      className="text-muted flex items-center gap-2 text-[11px] font-bold tracking-[0.12em] uppercase"
    >
      <FilterIconTile
        control={{ label: hero.label, labelEn: hero.labelEn, key: hero.key }}
        size="sm"
      />
      <span lang={fallbackLang(label.fallback, locale)}>{label.text}</span>
    </h2>
  )
}

function HeroAllChip({
  hero,
  locale,
  state,
  schema,
  selected,
}: {
  hero: HeroFilter
  locale: Locale
  state: SearchUrlState
  schema: FilterSchema
  selected: string | undefined
}) {
  const label = filterControlLabel(hero, locale)
  const text = allLabel(locale)
  const isCurrent = !selected
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={removeFilterFromState(state, schema, hero.key)}
      aria-current={isCurrent ? 'true' : undefined}
      aria-label={`${text}: ${label.text}`}
      className={cn(CHIP_BASE_CLASS, isCurrent && CHIP_SELECTED_INK_CLASS)}
    >
      {text}
    </Link>
  )
}

interface HeroSectionProps {
  hero: HeroFilter
  locale: Locale
  state: SearchUrlState
  schema: FilterSchema
}

function BodyHero({ hero, locale, state, schema }: HeroSectionProps) {
  const titleId = `browse-hero-${hero.key}`
  const selected = extractFilters(state)[hero.key]
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5">
      <HeroLabelRow hero={hero} locale={locale} titleId={titleId} />
      <div className={SCROLL_ROW_CLASS}>
        <HeroAllChip
          hero={hero}
          locale={locale}
          state={state}
          schema={schema}
          selected={selected}
        />
        {hero.options.map((option) => {
          const optionLabel = filterOptionLabel(option, locale)
          const isSelected = selected === option.value
          const variant = option.visualKey ?? carBodyVariant(option.label)
          return (
            <Link
              key={option.value}
              to="/$locale/search"
              params={{ locale }}
              search={toggleSelectFilterState(state, schema, hero.key, option.value)}
              aria-current={isSelected ? 'true' : undefined}
              className={cn(BODY_TILE_BASE_CLASS, isSelected && CHIP_SELECTED_BUTTER_CLASS)}
            >
              <img
                src={bodyTypeIllustrationUrl(variant)}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="h-6 w-10 shrink-0 object-contain"
              />
              <span lang={fallbackLang(optionLabel.fallback, locale)}>{optionLabel.text}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function ChipsHero({ hero, locale, state, schema }: HeroSectionProps) {
  const titleId = `browse-hero-${hero.key}`
  const selected = extractFilters(state)[hero.key]
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5">
      <HeroLabelRow hero={hero} locale={locale} titleId={titleId} />
      <div className={SCROLL_ROW_CLASS}>
        <HeroAllChip
          hero={hero}
          locale={locale}
          state={state}
          schema={schema}
          selected={selected}
        />
        {hero.options.map((option) => {
          const optionLabel = filterOptionLabel(option, locale)
          const isSelected = selected === option.value
          return (
            <Link
              key={option.value}
              to="/$locale/search"
              params={{ locale }}
              search={toggleSelectFilterState(state, schema, hero.key, option.value)}
              aria-current={isSelected ? 'true' : undefined}
              className={cn(CHIP_BASE_CLASS, isSelected && CHIP_SELECTED_INK_CLASS)}
            >
              <span lang={fallbackLang(optionLabel.fallback, locale)}>{optionLabel.text}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function FuelHero({ hero, locale, state, schema }: HeroSectionProps) {
  const titleId = `browse-hero-${hero.key}`
  const selected = extractFilters(state)[hero.key]
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5">
      <HeroLabelRow hero={hero} locale={locale} titleId={titleId} />
      <div className={SCROLL_ROW_CLASS}>
        <HeroAllChip
          hero={hero}
          locale={locale}
          state={state}
          schema={schema}
          selected={selected}
        />
        {hero.options.map((option) => {
          const optionLabel = filterOptionLabel(option, locale)
          const isSelected = selected === option.value
          const Icon = FUEL_ICONS[option.visualKey ?? 'other'] ?? Fuel
          return (
            <Link
              key={option.value}
              to="/$locale/search"
              params={{ locale }}
              search={toggleSelectFilterState(state, schema, hero.key, option.value)}
              aria-current={isSelected ? 'true' : undefined}
              className={cn(CHIP_BASE_CLASS, isSelected && CHIP_SELECTED_INK_CLASS)}
            >
              <Icon aria-hidden="true" strokeWidth={1.75} className="size-3.5 shrink-0" />
              <span lang={fallbackLang(optionLabel.fallback, locale)}>{optionLabel.text}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function SwatchHero({ hero, locale, state, schema }: HeroSectionProps) {
  const titleId = `browse-hero-${hero.key}`
  const selected = extractFilters(state)[hero.key]
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5">
      <HeroLabelRow hero={hero} locale={locale} titleId={titleId} />
      <div className={SCROLL_ROW_CLASS}>
        <HeroAllChip
          hero={hero}
          locale={locale}
          state={state}
          schema={schema}
          selected={selected}
        />
        {hero.options.map((option) => {
          const optionLabel = filterOptionLabel(option, locale)
          const isSelected = selected === option.value
          const hex = option.visualKey ?? colorSwatchHex(option.label)
          return (
            <Link
              key={option.value}
              to="/$locale/search"
              params={{ locale }}
              search={toggleSelectFilterState(state, schema, hero.key, option.value)}
              aria-current={isSelected ? 'true' : undefined}
              className={cn(CHIP_BASE_CLASS, isSelected && CHIP_SELECTED_BUTTER_CLASS)}
            >
              {hex && (
                <span
                  aria-hidden="true"
                  className="border-ink/25 size-3.5 shrink-0 rounded-full border"
                  style={{ backgroundColor: hex }}
                />
              )}
              <span lang={fallbackLang(optionLabel.fallback, locale)}>{optionLabel.text}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function filterBrandOptions(options: HeroFilterOption[], query: string): HeroFilterOption[] {
  const trimmed = query.trim()
  if (!trimmed) return options
  return options.filter((option) =>
    matchesFoldedQuery(foldText(`${option.label} ${option.labelEn ?? ''}`), trimmed),
  )
}

function HeroBrandPicker({ hero, locale, state, schema }: HeroSectionProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const titleId = `browse-hero-${hero.key}`
  const panelId = `browse-hero-${hero.key}-panel`

  const selectedValue = extractFilters(state)[hero.key]
  const selectedOption = hero.options.find((option) => option.value === selectedValue) ?? null
  const selectedLabel = selectedOption ? filterOptionLabel(selectedOption, locale) : null
  const options = filterBrandOptions(hero.options, query)

  useEffect(() => {
    if (!open) return undefined
    const timer = setTimeout(() => inputRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false)
    }
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  function close() {
    setOpen(false)
    setQuery('')
  }

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5">
      <HeroLabelRow hero={hero} locale={locale} titleId={titleId} />
      <div ref={rootRef} className="relative min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            ref={triggerRef}
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => {
              if (!open) setQuery('')
              setOpen(!open)
            }}
            className={cn(CHIP_BASE_CLASS, selectedOption ? CHIP_SELECTED_BUTTER_CLASS : undefined)}
          >
            {selectedOption && selectedLabel ? (
              <>
                <BrandLogo name={selectedOption.label} size="sm" />
                <span
                  lang={fallbackLang(selectedLabel.fallback, locale)}
                  className="max-w-[24ch] truncate"
                >
                  {selectedLabel.text}
                </span>
              </>
            ) : (
              <span>{locale === 'mk' ? 'Избери бренд' : 'Choose brand'}</span>
            )}
            <ChevronDown
              aria-hidden="true"
              className={cn(
                'text-muted size-3.5 shrink-0 transition-transform',
                open && 'rotate-180',
              )}
            />
          </button>
          {selectedOption && selectedLabel && (
            <Link
              to="/$locale/search"
              params={{ locale }}
              search={removeFilterFromState(state, schema, hero.key)}
              onClick={close}
              aria-label={`${locale === 'mk' ? 'Отстрани' : 'Remove'} ${selectedLabel.text}`}
              className="border-line bg-surface text-ink hover:border-ink inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition-colors"
            >
              <X aria-hidden="true" className="size-3.5 shrink-0" />
              {allLabel(locale)}
            </Link>
          )}
        </div>

        {open && (
          <div
            id={panelId}
            className="border-ink/15 bg-surface shadow-lift absolute top-full left-0 z-40 mt-2 w-[min(92vw,32rem)] rounded-2xl border p-3"
          >
            <div className="border-line focus-within:border-cobalt flex items-center gap-2 rounded-xl border px-3">
              <Search aria-hidden="true" className="text-muted size-4 shrink-0" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={locale === 'mk' ? 'Пребарај бренд' : 'Search brands'}
                placeholder={locale === 'mk' ? 'Пр. BMW, Audi…' : 'E.g. BMW, Audi…'}
                autoComplete="off"
                className="text-ink placeholder:text-muted/70 h-10 w-full min-w-0 bg-transparent text-sm font-medium"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    inputRef.current?.focus()
                  }}
                  aria-label={locale === 'mk' ? 'Исчисти пребарување' : 'Clear search'}
                  className="text-muted hover:text-ink"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              )}
            </div>

            {selectedOption && (
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={removeFilterFromState(state, schema, hero.key)}
                onClick={close}
                className="border-line text-ink hover:border-ink mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition-colors"
              >
                <X aria-hidden="true" className="size-3.5 shrink-0" />
                {locale === 'mk' ? 'Сите брендови' : 'All brands'}
              </Link>
            )}

            <div className="mt-2 grid max-h-80 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
              {options.map((option) => {
                const optionLabel = filterOptionLabel(option, locale)
                const isSelected = selectedValue === option.value
                return (
                  <Link
                    key={option.value}
                    to="/$locale/search"
                    params={{ locale }}
                    search={toggleSelectFilterState(state, schema, hero.key, option.value)}
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={close}
                    className={cn(
                      'flex min-w-0 items-center gap-2 rounded-xl border px-2 py-2 text-left transition-colors',
                      isSelected
                        ? 'border-ink bg-butter text-ink shadow-tag'
                        : 'border-line bg-surface text-ink hover:border-ink',
                    )}
                  >
                    <BrandLogo name={option.label} size="md" />
                    <span
                      lang={fallbackLang(optionLabel.fallback, locale)}
                      className="min-w-0 text-[11px] leading-tight font-bold break-words"
                    >
                      {optionLabel.text}
                    </span>
                  </Link>
                )
              })}
            </div>

            {options.length === 0 && (
              <p className="text-muted mt-3 flex items-center justify-center gap-2 px-3 py-4 text-center text-sm">
                <Search aria-hidden="true" className="size-4 shrink-0" />
                {locale === 'mk'
                  ? 'Нема бренд за тој поим. Пробај поинаку.'
                  : 'No brand matches that. Try another term.'}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function renderHero(props: HeroSectionProps): ReactNode {
  switch (props.hero.visual) {
    case 'body':
      return <BodyHero {...props} />
    case 'brand':
      return <HeroBrandPicker {...props} />
    case 'fuel':
      return <FuelHero {...props} />
    case 'swatches':
      return <SwatchHero {...props} />
    default:
      return <ChipsHero {...props} />
  }
}

/**
 * Rich category browse rail shown at the top of search results. Category rows
 * replace the old sidebar/mobile subcategory chips, and schema-driven hero
 * quick filters expose the first useful controls without fabricating counts.
 */
export function BrowseRail({ locale, taxonomy, state, schema }: BrowseRailProps) {
  const breadcrumb = categoryBreadcrumb(taxonomy.categories, state.cat ?? null)
  const active = breadcrumb[breadcrumb.length - 1] ?? null
  const heroes = active ? heroFiltersFor(active.id, schema) : []

  let categoryRows: ReactNode = null
  if (!active) {
    const topLevel = topLevelCategories(taxonomy)
    if (topLevel.length > 0) {
      categoryRows = (
        <nav aria-label={locale === 'mk' ? 'Категории' : 'Categories'} className="min-w-0">
          <div className={SCROLL_ROW_CLASS}>
            {topLevel.map((category) => (
              <CategoryTile key={category.id} category={category} locale={locale} state={state} />
            ))}
          </div>
        </nav>
      )
    }
  } else if (active.parentId != null) {
    const parentId = active.parentId
    const parent = taxonomy.categories.find((category) => category.id === parentId) ?? null
    const childrenOfParent = categoryChildren(taxonomy.categories, parentId)
    const siblings = childrenOfParent.length > 0 ? childrenOfParent : [active]
    const children = categoryChildren(taxonomy.categories, active.id)
    categoryRows = (
      <div className="flex min-w-0 flex-col gap-2">
        <nav
          aria-label={locale === 'mk' ? 'Сродни категории' : 'Related categories'}
          className="min-w-0"
        >
          <div className={SCROLL_ROW_CLASS}>
            <ParentTile locale={locale} state={state} parentId={parentId} parent={parent} />
            {siblings.map((category) => (
              <CategoryTile
                key={category.id}
                category={category}
                locale={locale}
                state={state}
                active={category.id === active.id}
              />
            ))}
          </div>
        </nav>
        {children.length > 0 && (
          <nav aria-label={locale === 'mk' ? 'Подкатегории' : 'Subcategories'} className="min-w-0">
            <div className={SCROLL_ROW_CLASS}>
              {children.map((child) => (
                <CategoryTile key={child.id} category={child} locale={locale} state={state} />
              ))}
            </div>
          </nav>
        )}
      </div>
    )
  } else {
    const children = categoryChildren(taxonomy.categories, active.id)
    if (children.length > 0) {
      categoryRows = (
        <nav aria-label={locale === 'mk' ? 'Подкатегории' : 'Subcategories'} className="min-w-0">
          <div className={SCROLL_ROW_CLASS}>
            {children.map((child) => (
              <CategoryTile key={child.id} category={child} locale={locale} state={state} />
            ))}
          </div>
        </nav>
      )
    }
  }

  if (!categoryRows && heroes.length === 0) return null

  return (
    <section
      aria-label={locale === 'mk' ? 'Разгледај категории' : 'Browse categories'}
      className="flex min-w-0 flex-col gap-4"
    >
      {categoryRows}
      {heroes.map((hero) => (
        <div key={hero.key} className="min-w-0">
          {renderHero({ hero, locale, state, schema })}
        </div>
      ))}
    </section>
  )
}
