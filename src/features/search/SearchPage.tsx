import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, ChevronDown, SlidersHorizontal, X } from 'lucide-react'

import { AdCard } from '#/components/AdCard'
import { FilterForm } from '#/components/FilterForm'
import { categoryOptionLabel } from '#/components/SearchStrip'
import { SearchEmpty } from '#/components/StatePanels'
import { cn } from '#/lib/cn'
import type { Locale, SearchResult, Taxonomy } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import { activeFilterCount } from '#/lib/search-params'

interface SearchPageProps {
  locale: Locale
  state: SearchUrlState
  result: SearchResult
  taxonomy: Taxonomy
}

interface Chip {
  key: keyof SearchUrlState
  label: string
}

function buildChips(state: SearchUrlState, taxonomy: Taxonomy, locale: Locale): Chip[] {
  const chips: Chip[] = []
  if (state.q) chips.push({ key: 'q', label: `„${state.q}“` })
  if (state.cat) {
    const category = taxonomy.categories.find((item) => item.id === state.cat)
    chips.push({
      key: 'cat',
      label: category ? categoryOptionLabel(locale, category) : `#${state.cat}`,
    })
  }
  if (state.city) {
    const city = taxonomy.cities.find((item) => item.id === state.city)
    chips.push({ key: 'city', label: city?.name ?? `#${state.city}` })
  }
  if (state.priceFrom) {
    chips.push({
      key: 'priceFrom',
      label: `${t(locale, 'search.priceFrom')}: €${formatNumber(state.priceFrom, locale)}`,
    })
  }
  if (state.priceTo) {
    chips.push({
      key: 'priceTo',
      label: `${t(locale, 'search.priceTo')}: €${formatNumber(state.priceTo, locale)}`,
    })
  }
  return chips
}

type PageItem = { kind: 'page'; page: number } | { kind: 'gap'; after: number }

function pageItems(current: number, total: number): PageItem[] {
  const wanted = new Set<number>([1, total, current - 1, current, current + 1])
  const pages = [...wanted].filter((page) => page >= 1 && page <= total).toSorted((a, b) => a - b)
  const items: PageItem[] = []
  let previous = 0
  for (const page of pages) {
    if (previous && page - previous > 1) items.push({ kind: 'gap', after: previous })
    items.push({ kind: 'page', page })
    previous = page
  }
  return items
}

function SortTabs({ locale, state }: { locale: Locale; state: SearchUrlState }) {
  const active = state.sort ?? 'newest'
  const options = [
    { value: 'newest', label: locale === 'mk' ? 'Најнови' : 'Newest' },
    { value: 'price_asc', label: locale === 'mk' ? 'Цена ↑' : 'Price ↑' },
  ] as const

  return (
    <fieldset className="border-line bg-surface m-0 inline-flex rounded-full border p-1">
      <legend className="sr-only">{t(locale, 'search.sort')}</legend>
      {options.map((option) => {
        const isActive = active === option.value
        return (
          <Link
            key={option.value}
            to="/$locale/search"
            params={{ locale }}
            search={{
              ...state,
              sort: option.value === 'newest' ? undefined : option.value,
              page: undefined,
            }}
            aria-current={isActive ? 'true' : undefined}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-[13px] font-bold transition-colors',
              isActive ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
            )}
          >
            {option.label}
          </Link>
        )
      })}
    </fieldset>
  )
}

export function SearchPage({ locale, state, result, taxonomy }: SearchPageProps) {
  const chips = buildChips(state, taxonomy, locale)
  const filterCount = activeFilterCount(state)
  const hasAnyResults = result.items.length > 0
  const page = state.page ?? 1
  const pages = pageItems(page, result.totalPages)

  const category = state.cat ? taxonomy.categories.find((item) => item.id === state.cat) : null
  const heading = state.q
    ? locale === 'mk'
      ? `Огласи за „${state.q}“`
      : `Listings for “${state.q}”`
    : category
      ? categoryOptionLabel(locale, category)
      : t(locale, 'search.title')

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 py-7 sm:px-6 sm:py-10 lg:px-8">
      <div className="mb-6 flex flex-col gap-3">
        <nav
          aria-label="Патека"
          className="text-muted flex flex-wrap items-center gap-1.5 text-sm font-semibold"
        >
          <Link to="/$locale" params={{ locale }} className="hover:text-ink">
            {t(locale, 'nav.home')}
          </Link>
          <span aria-hidden="true">/</span>
          <span className="text-ink">{t(locale, 'nav.search')}</span>
          {category && (
            <>
              <span aria-hidden="true">/</span>
              <span className="text-ink">{categoryOptionLabel(locale, category)}</span>
            </>
          )}
        </nav>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[clamp(1.75rem,3.2vw,2.55rem)] leading-tight font-extrabold tracking-[-0.045em]">
              {heading}
            </h1>
            <p className="text-muted mt-1.5 text-sm font-semibold tabular-nums">
              {formatNumber(result.total, locale)}{' '}
              {result.total === 1 ? t(locale, 'search.result') : t(locale, 'search.results')}
              {page > 1 && (
                <>
                  {' '}
                  · {t(locale, 'search.page')} {page} {t(locale, 'search.of')} {result.totalPages}
                </>
              )}
            </p>
          </div>
          <SortTabs locale={locale} state={state} />
        </div>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3 lg:sticky lg:top-24">
          <details className="group rounded-card border-ink/10 bg-surface shadow-card border lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-extrabold [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal aria-hidden="true" className="text-cobalt size-4" />
                {t(locale, 'search.filters')}
                {filterCount > 0 && (
                  <span className="bg-cobalt text-surface grid size-5 place-items-center rounded-full text-[11px] font-extrabold">
                    {filterCount}
                  </span>
                )}
              </span>
              <ChevronDown
                aria-hidden="true"
                className="text-muted size-4 transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="border-line/80 border-t p-5">
              <FilterForm locale={locale} taxonomy={taxonomy} state={state} idPrefix="mobile" />
            </div>
          </details>

          <aside className="rounded-card border-ink/10 bg-surface shadow-card hidden border p-5 lg:block">
            <h2 className="flex items-center gap-2 text-base font-extrabold tracking-[-0.01em]">
              <SlidersHorizontal aria-hidden="true" className="text-cobalt size-4" />
              {t(locale, 'search.filters')}
              {filterCount > 0 && (
                <span className="bg-cobalt text-surface grid size-5 place-items-center rounded-full text-[11px] font-extrabold">
                  {filterCount}
                </span>
              )}
            </h2>
            <div className="mt-5">
              <FilterForm locale={locale} taxonomy={taxonomy} state={state} idPrefix="desktop" />
            </div>
          </aside>
        </div>

        <div className="min-w-0">
          {chips.length > 0 && (
            <div className="mb-6 flex flex-wrap items-center gap-2">
              {chips.map((chip) => (
                <Link
                  key={chip.key}
                  to="/$locale/search"
                  params={{ locale }}
                  search={{ ...state, [chip.key]: undefined, page: undefined }}
                  aria-label={`${locale === 'mk' ? 'Отстрани' : 'Remove'} ${chip.label}`}
                  className="border-ink bg-surface text-ink shadow-tag inline-flex items-center gap-1.5 rounded-full border-2 py-1.5 pr-2 pl-3.5 text-[13px] font-bold transition-transform hover:-translate-y-0.5"
                >
                  {chip.label}
                  <span className="bg-ink text-surface grid size-5 place-items-center rounded-full">
                    <X aria-hidden="true" className="size-3" />
                  </span>
                </Link>
              ))}
              {chips.length > 1 && (
                <Link
                  to="/$locale/search"
                  params={{ locale }}
                  search={{ sort: state.sort }}
                  className="text-muted decoration-line hover:text-ink ml-1 text-[13px] font-semibold underline underline-offset-4"
                >
                  {t(locale, 'search.clearFilters')}
                </Link>
              )}
            </div>
          )}

          {!hasAnyResults ? (
            <SearchEmpty locale={locale} />
          ) : (
            <div className="flex flex-col gap-10">
              {result.promoted.length > 0 && (
                <section aria-label={t(locale, 'search.promoted')}>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2.5 text-sm font-extrabold tracking-[0.1em] uppercase">
                      <span className="border-ink bg-butter shadow-tag rounded-full border-2 px-2.5 py-1 text-[11px] tracking-[0.12em]">
                        {t(locale, 'search.promoted')}
                      </span>
                      <span className="text-muted text-xs font-semibold tracking-normal normal-case">
                        {t(locale, 'search.promotedNote')}
                      </span>
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                    {result.promoted.map((ad, index) => (
                      <AdCard key={ad.id} ad={ad} locale={locale} priority={index < 3} />
                    ))}
                  </div>
                </section>
              )}

              {result.organic.length > 0 && (
                <section aria-label={t(locale, 'search.organic')}>
                  {result.promoted.length > 0 && (
                    <h2 className="text-muted mb-4 text-sm font-extrabold tracking-[0.1em] uppercase">
                      {t(locale, 'search.organic')}
                    </h2>
                  )}
                  <div className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                    {result.organic.map((ad, index) => (
                      <AdCard
                        key={ad.id}
                        ad={ad}
                        locale={locale}
                        priority={result.promoted.length === 0 && index < 3}
                      />
                    ))}
                  </div>
                </section>
              )}

              {result.organic.length === 0 && result.promoted.length > 0 && (
                <p className="rounded-card border-line text-muted border border-dashed px-5 py-4 text-sm">
                  {locale === 'mk'
                    ? 'На оваа страница се прикажани само промотивни огласи. Отвори следна страница за органски резултати.'
                    : 'This page only has promoted listings. Open the next page for organic results.'}
                </p>
              )}

              {result.totalPages > 1 && (
                <nav
                  aria-label={locale === 'mk' ? 'Страници со резултати' : 'Result pages'}
                  className="border-line flex flex-wrap items-center justify-between gap-4 border-t pt-6"
                >
                  {page > 1 ? (
                    <Link
                      to="/$locale/search"
                      params={{ locale }}
                      search={{ ...state, page: page - 1 === 1 ? undefined : page - 1 }}
                      rel="prev"
                      className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-colors"
                    >
                      <ArrowLeft aria-hidden="true" className="size-4" />
                      {t(locale, 'search.prev')}
                    </Link>
                  ) : (
                    <span className="border-line/60 text-muted/50 inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold">
                      <ArrowLeft aria-hidden="true" className="size-4" />
                      {t(locale, 'search.prev')}
                    </span>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {pages.map((item) =>
                      item.kind === 'gap' ? (
                        <span
                          key={`gap-${item.after}`}
                          className="text-muted px-1 text-sm"
                          aria-hidden="true"
                        >
                          …
                        </span>
                      ) : (
                        <Link
                          key={item.page}
                          to="/$locale/search"
                          params={{ locale }}
                          search={{ ...state, page: item.page === 1 ? undefined : item.page }}
                          aria-label={`${t(locale, 'search.page')} ${item.page}`}
                          aria-current={item.page === page ? 'page' : undefined}
                          className={cn(
                            'grid size-10 place-items-center rounded-full text-sm font-bold transition-colors',
                            item.page === page
                              ? 'bg-ink text-surface'
                              : 'border border-line bg-surface text-ink hover:border-ink',
                          )}
                        >
                          {item.page}
                        </Link>
                      ),
                    )}
                  </div>

                  {page < result.totalPages ? (
                    <Link
                      to="/$locale/search"
                      params={{ locale }}
                      search={{ ...state, page: page + 1 }}
                      rel="next"
                      className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-extrabold transition-colors"
                    >
                      {t(locale, 'search.next')}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  ) : (
                    <span className="border-line/60 text-muted/50 inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-bold">
                      {t(locale, 'search.next')}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </span>
                  )}
                </nav>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
