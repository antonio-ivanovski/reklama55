import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'

import { CategoryVisualTile, bodyTypeIllustrationUrl } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { categoryIconFor } from '#/lib/catalog'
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
  const presentation = categoryIconFor(category.id, category.title)
  return (
    <Link
      to="/$locale/search"
      params={{ locale }}
      search={categoryLinkState(state, category.id)}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group focus-visible:outline-ink inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-full border p-1 pr-3.5 text-left text-[13px] font-bold transition-[border-color,background-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-3px]',
        active
          ? 'border-ink bg-butter text-ink'
          : 'border-ink/10 bg-surface text-ink hover:border-ink/35 hover:bg-canvas',
      )}
    >
      <CategoryVisualTile
        categoryId={category.id}
        title={category.title}
        tone={presentation.tone}
        visualSize="sm"
        className={cn(
          'size-8 rounded-full transition-transform duration-200 group-hover:scale-105',
          active && 'border-ink/20',
        )}
      />
      <span className="line-clamp-2 max-w-[10rem] leading-snug break-words whitespace-normal">
        {label}
      </span>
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
      className="border-ink/25 bg-canvas text-ink/85 hover:border-ink hover:bg-surface hover:text-ink focus-visible:outline-ink inline-flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-full border border-dashed p-1 pr-3.5 text-[13px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-3px]"
    >
      <span
        aria-hidden="true"
        className="border-ink/15 bg-surface grid size-8 shrink-0 place-items-center rounded-full border"
      >
        <SubjectVisual slug="all-categories" size="xs" />
      </span>
      <span className="whitespace-nowrap">{label}</span>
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
