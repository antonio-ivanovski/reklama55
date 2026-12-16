import { Link, useNavigate } from '@tanstack/react-router'
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUpNarrowWide,
  ChevronRight,
  Flame,
  Grid3x3,
  House,
  Info,
  Leaf,
  List,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'

import { AdActions } from '#/components/AdActions'
import { BrowseRail } from '#/components/BrowseRail'
import { CategoryVisual } from '#/components/CategoryVisual'
import { CompareTray } from '#/components/CompareTray'
import { FilterForm } from '#/components/FilterForm'
import { FilterIcon } from '#/components/FilterIcon'
import { FilterSheet } from '#/components/FilterSheet'
import { SaveSearchButton } from '#/components/SaveSearchButton'
import { SearchEmpty } from '#/components/StatePanels'
import { SubjectVisual } from '#/components/SubjectVisual'
import { SearchAgentTools } from '#/features/agent/SearchAgentTools'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, RowEnrichment, SearchResult, Taxonomy } from '#/lib/domain'
import { describeActiveFilters, removeFilterFromState, type FilterSchema } from '#/lib/filters'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import {
  activeFilterCount,
  buildSearchQueryString,
  cleanSearchState,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import { readStoredView, writeStoredView } from '#/lib/view-preference'

import { RecentSearchRecorder } from './RecentSearchRecorder'
import { ResultCard } from './ResultCard'
import { ResultRow } from './ResultRow'
import { RowEnrichmentProvider } from './row-enrichment-provider'

interface SearchPageProps {
  locale: Locale
  state: SearchUrlState
  result: SearchResult
  taxonomy: Taxonomy
  filterSchema: FilterSchema
  enrichments: Record<string, RowEnrichment>
  urlView?: 'grid'
}

interface ChipLink {
  id: string
  label: string
  fallback?: boolean
  search: SearchUrlState
  icon: ReactNode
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
    {
      value: 'newest',
      label: locale === 'mk' ? 'Најнови' : 'Newest',
      icon: ArrowDownWideNarrow,
    },
    {
      value: 'price_asc',
      label: locale === 'mk' ? 'Цена ↑' : 'Price ↑',
      icon: ArrowUpNarrowWide,
    },
  ] as const

  return (
    <fieldset className="border-line bg-surface m-0 inline-flex rounded-full border p-1">
      <legend className="sr-only">{t(locale, 'search.sort')}</legend>
      {options.map((option) => {
        const isActive = active === option.value
        const Icon = option.icon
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
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-bold transition-colors',
              isActive ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
            )}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {option.label}
          </Link>
        )
      })}
    </fieldset>
  )
}

function ViewToggle({
  locale,
  view,
  onChange,
}: {
  locale: Locale
  view: 'rows' | 'grid'
  onChange: (view: 'rows' | 'grid') => void
}) {
  const listLabel = locale === 'mk' ? 'Прикажи како листа' : 'Show as list'
  const gridLabel = locale === 'mk' ? 'Прикажи како мрежа' : 'Show as grid'
  return (
    <fieldset className="border-line bg-surface m-0 inline-flex rounded-full border p-1">
      <legend className="sr-only">{locale === 'mk' ? 'Начин на приказ' : 'View mode'}</legend>
      <button
        type="button"
        aria-label={listLabel}
        aria-pressed={view === 'rows'}
        onClick={() => onChange('rows')}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition-colors',
          view === 'rows' ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
        )}
      >
        <List aria-hidden="true" className="size-4" />
        <span className="hidden sm:inline">{locale === 'mk' ? 'Листа' : 'List'}</span>
      </button>
      <button
        type="button"
        aria-label={gridLabel}
        aria-pressed={view === 'grid'}
        onClick={() => onChange('grid')}
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition-colors',
          view === 'grid' ? 'bg-ink text-surface' : 'text-muted hover:text-ink',
        )}
      >
        <Grid3x3 aria-hidden="true" className="size-4" />
        <span className="hidden sm:inline">{locale === 'mk' ? 'Мрежа' : 'Grid'}</span>
      </button>
    </fieldset>
  )
}

export function SearchPage({
  locale,
  state,
  result,
  taxonomy,
  filterSchema,
  enrichments,
  urlView,
}: SearchPageProps) {
  const navigate = useNavigate()
  const view: 'rows' | 'grid' = urlView === 'grid' ? 'grid' : 'rows'
  const [sheetOpen, setSheetOpen] = useState(false)

  useEffect(() => {
    if (urlView === 'grid') return
    if (readStoredView() === 'grid') {
      void navigate({
        to: '/$locale/search',
        params: { locale },
        search: (previous) => ({ ...previous, view: 'grid' }),
        replace: true,
      })
    }
  }, [locale, navigate, urlView])

  const linkState: SearchUrlState = view === 'grid' ? { ...state, view: 'grid' } : { ...state }
  const breadcrumb = categoryBreadcrumb(taxonomy.categories, state.cat ?? null)
  const category = breadcrumb[breadcrumb.length - 1] ?? null
  const filterCount = activeFilterCount(linkState)
  // Upstream can repeat a promoted ad inside the organic list and occasionally duplicates rows.
  // Render each ad once, and never re-list a promoted ad as an organic result.
  const seenAdIds = new Set<number>()
  const promotedItems = result.promoted.filter((ad) => {
    if (seenAdIds.has(ad.id)) return false
    seenAdIds.add(ad.id)
    return true
  })
  const organicItems = result.organic.filter((ad) => {
    if (seenAdIds.has(ad.id)) return false
    seenAdIds.add(ad.id)
    return true
  })
  const hasAnyResults = promotedItems.length > 0 || organicItems.length > 0
  const page = state.page ?? 1
  const pages = pageItems(page, result.totalPages)
  const heading = state.q
    ? locale === 'mk'
      ? `Огласи за „${state.q}“`
      : `Listings for “${state.q}”`
    : category
      ? categoryOptionLabel(locale, category)
      : t(locale, 'search.title')
  const selectedCityName = state.city
    ? (taxonomy.cities.find((item) => item.id === state.city)?.name ?? null)
    : null
  const savedSearchParts: string[] = [
    state.q
      ? `„${state.q}“`
      : category
        ? categoryOptionLabel(locale, category)
        : t(locale, 'search.title'),
  ]
  if (selectedCityName) savedSearchParts.push(selectedCityName)
  if (state.priceFrom) savedSearchParts.push(`≥ €${formatNumber(state.priceFrom, locale)}`)
  if (state.priceTo) savedSearchParts.push(`≤ €${formatNumber(state.priceTo, locale)}`)
  const savedSearchLabel = savedSearchParts.join(' · ')

  function categoryState(categoryId: number): SearchUrlState {
    const cleared = withoutPropertyFilters(linkState)
    return cleanSearchState({ ...cleared, cat: categoryId, page: undefined })
  }

  function changeView(next: 'rows' | 'grid') {
    writeStoredView(next)
    void navigate({
      to: '/$locale/search',
      params: { locale },
      search: { ...linkState, view: next === 'grid' ? 'grid' : undefined },
    })
  }

  const chips: ChipLink[] = []
  if (state.q) {
    chips.push({
      id: 'q',
      label: `„${state.q}“`,
      search: { ...linkState, q: undefined, page: undefined },
      icon: <SubjectVisual slug="search" size="2xs" className="shrink-0" />,
    })
  }
  if (state.cat && category) {
    chips.push({
      id: 'cat',
      label: categoryOptionLabel(locale, category),
      search: cleanSearchState({
        ...withoutPropertyFilters(linkState),
        cat: undefined,
        page: undefined,
      }),
      icon: (
        <CategoryVisual
          categoryId={category.id}
          title={category.title}
          size="2xs"
          className="shrink-0"
        />
      ),
    })
  }
  if (state.city) {
    const city = taxonomy.cities.find((item) => item.id === state.city)
    chips.push({
      id: 'city',
      label: city?.name ?? `#${state.city}`,
      search: { ...linkState, city: undefined, page: undefined },
      icon: <SubjectVisual slug="map-pin" size="2xs" className="shrink-0" />,
    })
  }
  if (state.priceFrom) {
    chips.push({
      id: 'priceFrom',
      label: `${t(locale, 'search.priceFrom')}: €${formatNumber(state.priceFrom, locale)}`,
      search: { ...linkState, priceFrom: undefined, page: undefined },
      icon: <SubjectVisual slug="price" size="2xs" className="shrink-0" />,
    })
  }
  if (state.priceTo) {
    chips.push({
      id: 'priceTo',
      label: `${t(locale, 'search.priceTo')}: €${formatNumber(state.priceTo, locale)}`,
      search: { ...linkState, priceTo: undefined, page: undefined },
      icon: <SubjectVisual slug="price" size="2xs" className="shrink-0" />,
    })
  }
  for (const chip of describeActiveFilters(linkState, filterSchema, locale)) {
    const control = filterSchema.controls.find((item) =>
      item.kind === 'range'
        ? item.fromKey === chip.controlKey || item.toKey === chip.controlKey
        : item.key === chip.controlKey,
    )
    chips.push({
      id: chip.id,
      label: chip.label,
      fallback: chip.fallback,
      search: removeFilterFromState(linkState, filterSchema, chip.controlKey),
      icon: <FilterIcon control={control ?? { label: chip.label, kind: 'unknown' }} />,
    })
  }

  const clearAllSearch: SearchUrlState = {}
  if (state.sort === 'price_asc') clearAllSearch.sort = 'price_asc'
  if (view === 'grid') clearAllSearch.view = 'grid'

  const listClass =
    view === 'grid'
      ? 'grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3'
      : 'flex w-full max-w-[980px] flex-col gap-4'

  function renderResults(items: SearchResult['items'], basePriority: number) {
    if (view === 'grid') {
      return items.map((ad, index) => (
        <ResultCard
          key={ad.id}
          ad={ad}
          locale={locale}
          priority={index < basePriority}
          initialEnrichment={enrichments[String(ad.id)]}
        />
      ))
    }
    return items.map((ad, index) => (
      <ResultRow
        key={ad.id}
        ad={ad}
        locale={locale}
        priority={index < basePriority}
        initialEnrichment={enrichments[String(ad.id)]}
        actions={<AdActions ad={ad} locale={locale} variant="row" />}
      />
    ))
  }

  return (
    <RowEnrichmentProvider initial={enrichments}>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <RecentSearchRecorder locale={locale} state={state} taxonomy={taxonomy} />
        <div className="mb-5 flex flex-col gap-3">
          <nav
            aria-label="Патека"
            className="text-muted flex flex-wrap items-center gap-1.5 text-sm font-semibold"
          >
            <Link
              to="/$locale"
              params={{ locale }}
              className="hover:text-ink inline-flex items-center gap-1.5"
            >
              <House aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'nav.home')}
            </Link>
            <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
            <Link
              to="/$locale/search"
              params={{ locale }}
              className="hover:text-ink inline-flex items-center gap-1.5"
            >
              <Search aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'nav.search')}
            </Link>
            {breadcrumb.map((item, index) => {
              const isLast = index === breadcrumb.length - 1
              return (
                <span key={item.id} className="inline-flex items-center gap-1.5">
                  <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
                  {isLast ? (
                    <span
                      aria-current="page"
                      className="text-ink inline-flex min-w-0 items-center gap-1.5"
                    >
                      <CategoryVisual
                        categoryId={item.id}
                        title={item.title}
                        size="2xs"
                        className="shrink-0"
                      />
                      <span className="truncate">{categoryOptionLabel(locale, item)}</span>
                    </span>
                  ) : (
                    <Link
                      to="/$locale/search"
                      params={{ locale }}
                      search={categoryState(item.id)}
                      className="hover:text-ink inline-flex items-center gap-1.5"
                    >
                      <CategoryVisual
                        categoryId={item.id}
                        title={item.title}
                        size="2xs"
                        className="shrink-0"
                      />
                      {categoryOptionLabel(locale, item)}
                    </Link>
                  )}
                </span>
              )
            })}
          </nav>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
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
            <div className="flex flex-wrap items-center gap-2">
              <SortTabs locale={locale} state={linkState} />
              <ViewToggle locale={locale} view={view} onChange={changeView} />
              <a
                href={`/${locale}/agent${buildSearchQueryString({
                  ...(state.q ? { q: state.q } : {}),
                  ...(state.cat ? { cat: state.cat } : {}),
                  ...(state.city ? { city: state.city } : {}),
                })}`}
                className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/60 inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition-colors"
              >
                <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
                {locale === 'mk' ? 'Прашај асистент' : 'Ask assistant'}
              </a>
              <SaveSearchButton locale={locale} search={linkState} label={savedSearchLabel} />
            </div>
          </div>
        </div>

        <div className="mb-6">
          <BrowseRail
            key={buildSearchQueryString(state)}
            locale={locale}
            taxonomy={taxonomy}
            state={linkState}
            schema={filterSchema}
          />
        </div>

        <div className="border-line/80 bg-canvas/95 sticky top-[68px] z-30 -mx-4 mb-5 flex items-center gap-2 border-y px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen(true)}
            className="bg-ink text-surface shadow-tag inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-extrabold"
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {t(locale, 'search.filters')}
            {filterCount > 0 && (
              <span className="bg-butter text-ink grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold">
                {filterCount}
              </span>
            )}
          </button>
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[280px_minmax(0,1fr)]">
          <aside className="rounded-card border-ink/10 bg-surface shadow-card hidden border p-5 lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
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
              <FilterForm
                key={buildSearchQueryString(state)}
                locale={locale}
                taxonomy={taxonomy}
                state={linkState}
                schema={filterSchema}
                idPrefix="desktop"
                variant="desktop"
              />
            </div>
          </aside>

          <div className="min-w-0">
            {chips.length > 0 && (
              <div className="mb-6 flex flex-wrap items-center gap-2">
                {chips.map((chip) => (
                  <Link
                    key={chip.id}
                    to="/$locale/search"
                    params={{ locale }}
                    search={chip.search}
                    aria-label={`${locale === 'mk' ? 'Отстрани' : 'Remove'} ${chip.label}`}
                    className="border-ink bg-surface text-ink shadow-tag inline-flex max-w-full items-center gap-1.5 rounded-full border-2 py-1.5 pr-2 pl-3.5 text-[13px] font-bold transition-transform hover:-translate-y-0.5"
                  >
                    <span className="text-ink/65 inline-flex shrink-0 items-center">
                      {chip.icon}
                    </span>
                    <span
                      lang={chip.fallback && locale === 'en' ? 'mk' : undefined}
                      className="min-w-0 truncate"
                    >
                      {chip.label}
                    </span>
                    <span className="bg-ink text-surface grid size-5 place-items-center rounded-full">
                      <X aria-hidden="true" className="size-3" />
                    </span>
                  </Link>
                ))}
                {chips.length > 0 && (
                  <Link
                    to="/$locale/search"
                    params={{ locale }}
                    search={clearAllSearch}
                    className="text-muted decoration-line hover:text-ink ml-1 inline-flex items-center gap-1.5 text-[13px] font-semibold underline underline-offset-4"
                  >
                    <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
                    {t(locale, 'search.clearFilters')}
                  </Link>
                )}
              </div>
            )}

            {!hasAnyResults ? (
              <SearchEmpty locale={locale} state={linkState} />
            ) : (
              <div className="flex flex-col gap-10">
                {promotedItems.length > 0 && (
                  <section aria-label={t(locale, 'search.promoted')}>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2.5 text-sm font-extrabold tracking-[0.1em] uppercase">
                        <span className="border-ink bg-butter shadow-tag inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[11px] tracking-[0.12em]">
                          <Flame aria-hidden="true" className="size-3 shrink-0" />
                          {t(locale, 'search.promoted')}
                        </span>
                        <span className="text-muted text-xs font-semibold tracking-normal normal-case">
                          {t(locale, 'search.promotedNote')}
                        </span>
                      </h2>
                    </div>
                    <div className={listClass}>{renderResults(promotedItems, 2)}</div>
                  </section>
                )}

                {organicItems.length > 0 && (
                  <section aria-label={t(locale, 'search.organic')}>
                    {promotedItems.length > 0 && (
                      <h2 className="text-muted mb-4 flex items-center gap-2 text-sm font-extrabold tracking-[0.1em] uppercase">
                        <Leaf aria-hidden="true" className="size-4 shrink-0" />
                        {t(locale, 'search.organic')}
                      </h2>
                    )}
                    <div className={listClass}>
                      {renderResults(organicItems, promotedItems.length === 0 ? 2 : 0)}
                    </div>
                  </section>
                )}

                {organicItems.length === 0 && promotedItems.length > 0 && (
                  <p className="rounded-card border-line text-muted flex items-start gap-2 border border-dashed px-5 py-4 text-sm">
                    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {locale === 'mk'
                        ? 'На оваа страница се прикажани само промотивни огласи. Отвори следна страница за органски резултати.'
                        : 'This page only has promoted listings. Open the next page for organic results.'}
                    </span>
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
                        search={{ ...linkState, page: page - 1 === 1 ? undefined : page - 1 }}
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
                            search={{ ...linkState, page: item.page === 1 ? undefined : item.page }}
                            aria-label={`${t(locale, 'search.page')} ${item.page}`}
                            aria-current={item.page === page ? 'page' : undefined}
                            className={cn(
                              'grid size-10 place-items-center rounded-full text-sm font-bold transition-colors',
                              item.page === page
                                ? 'bg-ink text-surface'
                                : 'border-line bg-surface text-ink hover:border-ink border',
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
                        search={{ ...linkState, page: page + 1 }}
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

        <FilterSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          locale={locale}
          taxonomy={taxonomy}
          state={linkState}
          schema={filterSchema}
        />

        <CompareTray locale={locale} />
        <SearchAgentTools
          locale={locale}
          state={state}
          taxonomy={taxonomy}
          filterSchema={filterSchema}
        />
      </div>
    </RowEnrichmentProvider>
  )
}
