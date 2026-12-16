import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpNarrowWide,
  Banknote,
  BookmarkPlus,
  CalendarDays,
  ExternalLink,
  MapPin,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { SubjectVisual } from '#/components/SubjectVisual'
import { SavedSearchAlertControl } from '#/features/account/AlertControls'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import { categoryOptionLabel } from '#/lib/categories'
import type { Locale, Taxonomy } from '#/lib/domain'
import { formatDate, formatNumber } from '#/lib/format'
import type { SavedSearch } from '#/lib/local-store'
import { removeSavedSearch } from '#/lib/local-store'
import { extractFilters } from '#/lib/search-params'

interface SummaryChip {
  key: string
  icon: ReactNode
  label: string
}

function summaryChips(saved: SavedSearch, locale: Locale, taxonomy: Taxonomy): SummaryChip[] {
  const mk = locale === 'mk'
  const search = saved.search
  const chips: SummaryChip[] = []
  if (search.q) {
    chips.push({
      key: 'q',
      icon: <Search aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />,
      label: `„${search.q}“`,
    })
  }
  if (search.cat) {
    const category = taxonomy.categories.find((item) => item.id === search.cat)
    chips.push({
      key: 'cat',
      icon: category ? (
        <CategoryVisual
          categoryId={category.id}
          title={category.title}
          size="2xs"
          className="shrink-0"
        />
      ) : (
        <SubjectVisual slug="tag" size="2xs" className="shrink-0" />
      ),
      label: category
        ? categoryOptionLabel(locale, category)
        : `${mk ? 'Категорија' : 'Category'} #${search.cat}`,
    })
  }
  if (search.city) {
    const city = taxonomy.cities.find((item) => item.id === search.city)
    chips.push({
      key: 'city',
      icon: <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />,
      label: city?.name ?? `${mk ? 'Град' : 'City'} #${search.city}`,
    })
  }
  if (search.priceFrom) {
    chips.push({
      key: 'priceFrom',
      icon: <Banknote aria-hidden="true" className="size-3.5 shrink-0" />,
      label: `${mk ? 'Од' : 'From'} €${formatNumber(search.priceFrom, locale)}`,
    })
  }
  if (search.priceTo) {
    chips.push({
      key: 'priceTo',
      icon: <Banknote aria-hidden="true" className="size-3.5 shrink-0" />,
      label: `${mk ? 'До' : 'Up to'} €${formatNumber(search.priceTo, locale)}`,
    })
  }
  if (search.sort === 'price_asc') {
    chips.push({
      key: 'sort',
      icon: <ArrowUpNarrowWide aria-hidden="true" className="size-3.5 shrink-0" />,
      label: mk ? 'Цена ↑' : 'Price ↑',
    })
  }
  const filterCount = Object.keys(extractFilters(search)).length
  if (filterCount > 0) {
    chips.push({
      key: 'filters',
      icon: <SlidersHorizontal aria-hidden="true" className="size-3.5 shrink-0" />,
      label: `${filterCount} ${mk ? 'филтри' : filterCount === 1 ? 'filter' : 'filters'}`,
    })
  }
  return chips
}

export function SavedSearchesTab({
  locale,
  savedSearches,
  taxonomy,
}: {
  locale: Locale
  savedSearches: Record<string, SavedSearch>
  taxonomy: Taxonomy
}) {
  const mk = locale === 'mk'
  const items = Object.values(savedSearches).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )

  if (items.length === 0) {
    return (
      <div className="rounded-card border-ink/20 bg-surface flex flex-col items-center gap-4 border border-dashed px-6 py-14 text-center">
        <span className="border-ink bg-butter shadow-tag grid size-14 -rotate-2 place-items-center rounded-2xl border-2">
          <BookmarkPlus aria-hidden="true" className="size-6" />
        </span>
        <div className="max-w-md">
          <h2 className="text-xl font-extrabold tracking-[-0.02em]">
            {mk ? 'Нема зачувани пребарувања.' : 'No saved searches yet.'}
          </h2>
          <p className="text-muted mt-2 text-sm leading-relaxed">
            {mk
              ? 'Направи пребарување, па притисни „Зачувај пребарување“ во резултатите за брзо да се вратиш подоцна.'
              : 'Run a search, then press “Save search” in the results to jump back to it later.'}
          </p>
        </div>
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <Search aria-hidden="true" className="size-4" />
          {mk ? 'Пребарај огласи' : 'Browse listings'}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {items.map((saved) => {
        const chips = summaryChips(saved, locale, taxonomy)
        return (
          <article
            key={saved.id}
            className="rounded-card border-ink/10 bg-surface shadow-card flex flex-col gap-4 border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
          >
            <div className="min-w-0">
              <div className="flex items-start gap-2.5">
                <span className="border-ink/10 bg-skyblock/55 text-ink grid size-9 shrink-0 place-items-center rounded-xl border">
                  <BookmarkPlus aria-hidden="true" className="size-4" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[16px] leading-snug font-extrabold tracking-[-0.01em] break-words">
                    {saved.label}
                  </h2>
                  <p className="text-muted mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold">
                    <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
                    {mk ? 'Зачувано' : 'Saved'} {formatDate(saved.createdAt, locale)}
                  </p>
                </div>
              </div>

              {chips.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {chips.map((chip) => (
                    <span
                      key={chip.key}
                      className="border-line bg-canvas/70 text-ink/85 inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold"
                    >
                      {chip.icon}
                      <span className="truncate">{chip.label}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-muted mt-3 text-xs font-medium">
                  {mk ? 'Сите огласи, без филтри.' : 'All listings, no filters.'}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <SavedSearchAlertControl
                queryString={canonicalSavedSearchQuery(saved.search)}
                label={saved.label}
                locale={locale}
              />
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={saved.search}
                className="bg-ink text-surface hover:bg-cobalt inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors"
              >
                <ExternalLink aria-hidden="true" className="size-4" />
                {mk ? 'Отвори' : 'Open'}
              </Link>
              <button
                type="button"
                onClick={() => {
                  removeSavedSearch(saved.id)
                }}
                aria-label={`${mk ? 'Избриши зачувано пребарување' : 'Remove saved search'}: ${saved.label}`}
                title={mk ? 'Избриши зачувано пребарување' : 'Remove saved search'}
                className="border-ink/15 bg-surface text-ink hover:border-danger hover:bg-peachblock/50 inline-flex size-10 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </div>
          </article>
        )
      })}
    </div>
  )
}
