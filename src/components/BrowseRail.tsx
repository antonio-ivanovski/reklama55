import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'

import { CategoryVisual, bodyTypeIllustrationUrl } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import {
  categoryBreadcrumb,
  categoryChildren,
  categoryOptionLabel,
  topLevelCategories,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Category, Locale, Taxonomy } from '#/lib/domain'
import { carBodyVariant } from '#/lib/filter-heroes'
import {
  bodyTypeFilter,
  filterControlLabel,
  filterOptionLabel,
  toggleSelectFilterState,
  type FilterSchema,
} from '#/lib/filters'
import { extractFilters, withoutPropertyFilters, type SearchUrlState } from '#/lib/search-params'

interface BrowseRailProps {
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
}

const SCROLL_ROW_CLASS =
  'flex snap-x gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

function categoryLinkState(base: SearchUrlState, categoryId: number): SearchUrlState {
  const next = withoutPropertyFilters(base)
  delete next.page
  next.cat = categoryId
  return next
}

/**
 * Keeps the active category tile visible in a horizontal scroll-snap row
 * (e.g. when editorial ordering moves the selected option off-screen).
 */
function useScrollSelectedIntoView(selectedKey: string | undefined) {
  const rowRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const row = rowRef.current
    if (!row || !selectedKey) return
    const chip = row.querySelector<HTMLElement>('[aria-current="page"]')
    if (!chip) return
    const rowRect = row.getBoundingClientRect()
    const chipRect = chip.getBoundingClientRect()
    if (chipRect.left >= rowRect.left && chipRect.right <= rowRect.right) return
    const center = chipRect.left - rowRect.left + row.scrollLeft + chipRect.width / 2
    row.scrollLeft = Math.max(0, center - row.clientWidth / 2)
  }, [selectedKey])
  return rowRef
}

function allLabel(locale: Locale): string {
  return locale === 'mk' ? 'Сите' : 'All'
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
        'inline-flex h-10 shrink-0 snap-start items-center gap-2 rounded-full border px-2 pr-3.5 text-[13px] font-bold whitespace-nowrap transition-colors',
        active
          ? 'border-ink bg-butter text-ink'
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
      className="border-line bg-canvas text-ink hover:border-ink inline-flex h-10 shrink-0 snap-start items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold whitespace-nowrap transition-colors"
    >
      <SubjectVisual slug="all-categories" size="xs" />
      {label}
    </Link>
  )
}

export function BodyTypeRow({
  locale,
  state,
  schema,
}: Pick<BrowseRailProps, 'locale' | 'state'> & { schema: FilterSchema }) {
  const control = bodyTypeFilter(schema)
  const selected = control ? (extractFilters(state)[control.key] ?? '') : ''
  const rowRef = useScrollSelectedIntoView(control ? `${control.key}:${selected}` : undefined)
  if (!control) return null
  const heading = filterControlLabel(control, locale)
  const options = [{ value: '', label: 'Сите', labelEn: 'All' }, ...control.options]
  return (
    <nav aria-label={heading.text} className="mt-3 min-w-0">
      <h2 lang={heading.fallback ? 'mk' : undefined} className="mb-1.5 text-[13px] font-extrabold">
        {heading.text}
      </h2>
      <div ref={rowRef} className={SCROLL_ROW_CLASS}>
        {options.map((option) => {
          const label = filterOptionLabel(option, locale)
          const active = selected === option.value
          return (
            <Link
              key={option.value}
              to="/$locale/search"
              params={{ locale }}
              search={toggleSelectFilterState(state, schema, control.key, option.value)}
              resetScroll={false}
              activeOptions={{ exact: true }}
              aria-current={active ? 'page' : undefined}
              lang={label.fallback ? 'mk' : undefined}
              className={cn(
                'inline-flex min-w-20 shrink-0 snap-start flex-col items-center justify-center gap-0.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-offset-[-3px] sm:grow',
                active
                  ? 'border-ink bg-butter text-ink'
                  : 'border-line bg-surface text-ink hover:border-ink',
              )}
            >
              {option.value ? (
                <img
                  width={60}
                  height={35}
                  src={bodyTypeIllustrationUrl(carBodyVariant(option.label))}
                  alt=""
                  draggable={false}
                />
              ) : (
                <SubjectVisual slug="all-categories" size="sm" className="size-[35px]" />
              )}
              {label.text}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

/** Search-page navigation within the taxonomy branch. */
export function BrowseRail({ locale, taxonomy, state }: BrowseRailProps) {
  const breadcrumb = categoryBreadcrumb(taxonomy.categories, state.cat ?? null)
  const active = breadcrumb[breadcrumb.length - 1] ?? null
  const siblingRowRef = useScrollSelectedIntoView(
    active?.parentId != null ? String(active.id) : undefined,
  )

  let categoryRows = null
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
          <div ref={siblingRowRef} className={SCROLL_ROW_CLASS}>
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

  if (!categoryRows) return null

  return (
    <section
      aria-label={locale === 'mk' ? 'Разгледај категории' : 'Browse categories'}
      className="flex min-w-0 flex-col gap-2"
    >
      {categoryRows}
    </section>
  )
}
