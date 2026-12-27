import { Link, useNavigate } from '@tanstack/react-router'
import {
  ChevronRight,
  Flame,
  House,
  Info,
  Leaf,
  LoaderCircle,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { CompareTray } from '#/components/CompareTray'
import { FilterForm } from '#/components/FilterForm'
import { FilterIcon } from '#/components/FilterIcon'
import { FilterSheet } from '#/components/FilterSheet'
import { ResultsToolbar, SearchSortTabs } from '#/components/ResultsToolbar'
import { SearchEmpty } from '#/components/StatePanels'
import { SubjectVisual } from '#/components/SubjectVisual'
import { openAssistant } from '#/features/agent/agent-launcher'
import { SearchAgentTools } from '#/features/agent/SearchAgentTools'
import { SavedSearchStrip } from '#/features/saved/SavedSearchStrip'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import { getCategoryHubSlug } from '#/lib/category-hubs'
import type {
  AdSummary,
  Locale,
  RowEnrichment,
  SearchHiddenSegment,
  SearchPageResult,
  SearchTimelineEntry,
  Taxonomy,
} from '#/lib/domain'
import { describeActiveFilters, removeFilterFromState, type FilterSchema } from '#/lib/filters'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import { KEYWORD_FOCUS_EVENT, KEYWORD_FOCUS_HASH } from '#/lib/search-focus'
import {
  activeFilterCount,
  buildSearchQueryString,
  cleanSearchState,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import {
  canonicalSearchCriteria,
  type LoadHiddenSearchResponse,
  type LoadMoreSearchResponse,
} from '#/lib/search-stream'
import {
  mergeSearchTimelineEntries,
  searchTimelineSlotKey,
  splitSearchTimeline,
  type SearchTimelineSlot,
} from '#/lib/search-timeline'
import { readStoredView, writeStoredView } from '#/lib/view-preference'
import { loadHiddenSearchSegment, loadMoreSearchResults } from '#/server/public.functions'

import { HiddenSegment } from './HiddenSegment'
import { RecentSearchRecorder } from './RecentSearchRecorder'
import { ResultCard } from './ResultCard'
import { ResultRow } from './ResultRow'
import { RowEnrichmentProvider } from './row-enrichment-provider'
import { registerActiveSearchStream } from './search-stream-controller'

type LoadMoreInput = { state: SearchUrlState; cursor: string }
type LoadHiddenInput = { state: SearchUrlState; cursor: string }

function defaultLoadMore(input: LoadMoreInput): Promise<LoadMoreSearchResponse> {
  return loadMoreSearchResults({ data: input })
}

function defaultLoadHidden(input: LoadHiddenInput): Promise<LoadHiddenSearchResponse> {
  return loadHiddenSearchSegment({ data: input })
}

interface SearchPageProps {
  locale: Locale
  state: SearchUrlState
  result: SearchPageResult
  taxonomy: Taxonomy
  filterSchema: FilterSchema
  enrichments?: Record<string, RowEnrichment>
  urlView?: 'grid'
  /** Renders a fixed SSR batch (crawlable continuation page) without Load more. */
  staticPage?: boolean
  fullStream?: boolean
  /** Optional SSR discovery pagination rendered below the stream controls. */
  discoveryPagination?: ReactNode
  renderFirstContinuation?: (onLoadMore: () => void) => ReactNode
  /** Test/integration seam; production uses the load-more server function. */
  loadMore?: (input: LoadMoreInput) => Promise<LoadMoreSearchResponse>
  /** Test/integration seam; production uses the hidden-segment server function. */
  loadHidden?: (input: LoadHiddenInput) => Promise<LoadHiddenSearchResponse>
}

const EMPTY_ENRICHMENTS: Record<string, RowEnrichment> = {}

interface ChipLink {
  id: string
  label: string
  fallback?: boolean
  search: SearchUrlState
  icon: ReactNode
}

interface SearchStreamState {
  criteriaKey: string
  sourceResult: SearchPageResult
  entries: SearchTimelineEntry[]
  nextCursor: string | null
  windowCapped: boolean
  loadingMore: boolean
  loadMoreError: boolean
}

function createStreamState(criteriaKey: string, result: SearchPageResult): SearchStreamState {
  return {
    criteriaKey,
    sourceResult: result,
    entries: result.timeline,
    nextCursor: result.nextCursor,
    windowCapped: result.windowCapped,
    loadingMore: false,
    loadMoreError: false,
  }
}

export function SearchPage({
  locale,
  state,
  result,
  taxonomy,
  filterSchema,
  enrichments = EMPTY_ENRICHMENTS,
  urlView,
  staticPage = false,
  fullStream = false,
  discoveryPagination,
  renderFirstContinuation,
  loadMore,
  loadHidden,
}: SearchPageProps) {
  const navigate = useNavigate()
  const view: 'rows' | 'grid' = urlView === 'grid' ? 'grid' : 'rows'
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetFocusKeyword, setSheetFocusKeyword] = useState(false)

  // Header search shortcut: open the filter sheet on the keyword field, either from a
  // `#keyword` landing or an in-page request when the header link would be a no-op.
  useEffect(() => {
    const openOnKeyword = () => {
      setSheetFocusKeyword(true)
      setSheetOpen(true)
    }
    if (window.location.hash === `#${KEYWORD_FOCUS_HASH}`) {
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      )
      openOnKeyword()
    }
    window.addEventListener(KEYWORD_FOCUS_EVENT, openOnKeyword)
    return () => window.removeEventListener(KEYWORD_FOCUS_EVENT, openOnKeyword)
  }, [])
  const requestLoadMore = loadMore ?? defaultLoadMore
  const requestLoadHidden = loadHidden ?? defaultLoadHidden
  const criteriaKey = canonicalSearchCriteria(state)
  const [stream, setStream] = useState<SearchStreamState>(() =>
    createStreamState(criteriaKey, result),
  )
  const updateStream = useCallback(
    (updater: (previous: SearchStreamState) => SearchStreamState) => {
      setStream((previous) => {
        const base =
          previous.criteriaKey === criteriaKey && previous.sourceResult === result
            ? previous
            : createStreamState(criteriaKey, result)
        return updater(base)
      })
    },
    [criteriaKey, result],
  )

  const activeStream =
    stream.criteriaKey === criteriaKey && stream.sourceResult === result
      ? stream
      : createStreamState(criteriaKey, result)

  useEffect(() => {
    if (staticPage || urlView === 'grid') return
    if (readStoredView() === 'grid') {
      void navigate({
        to: '/$locale/search',
        params: { locale },
        search: (previous) => ({ ...previous, view: 'grid' }),
        replace: true,
      })
    }
  }, [locale, navigate, staticPage, urlView])

  const appendBatchFromController = useCallback(
    async (batch: SearchPageResult): Promise<void> => {
      updateStream((previous) => ({
        ...previous,
        entries: mergeSearchTimelineEntries(previous.entries, batch.timeline),
        nextCursor: batch.nextCursor,
        windowCapped: previous.windowCapped || batch.windowCapped,
        loadMoreError: false,
      }))
    },
    [updateStream],
  )

  useEffect(
    () =>
      registerActiveSearchStream({
        criteriaKey,
        appendBatch: appendBatchFromController,
      }),
    [appendBatchFromController, criteriaKey],
  )

  async function handleLoadMore(): Promise<void> {
    if (activeStream.loadingMore || activeStream.nextCursor === null) return
    const cursor = activeStream.nextCursor
    const requestKey = criteriaKey
    const requestResult = result
    updateStream((previous) => ({ ...previous, loadingMore: true, loadMoreError: false }))
    const updateIfCurrent = (updater: (previous: SearchStreamState) => SearchStreamState): void => {
      setStream((previous) =>
        previous.criteriaKey === requestKey && previous.sourceResult === requestResult
          ? updater(previous)
          : previous,
      )
    }
    let response: LoadMoreSearchResponse
    try {
      response = await requestLoadMore({ state, cursor })
    } catch {
      updateIfCurrent((previous) => ({ ...previous, loadingMore: false, loadMoreError: true }))
      return
    }
    if (!response.ok) {
      updateIfCurrent((previous) => ({ ...previous, loadingMore: false, loadMoreError: true }))
      return
    }
    const loaded = response.result
    updateIfCurrent((previous) => ({
      ...previous,
      entries: mergeSearchTimelineEntries(previous.entries, loaded.timeline),
      nextCursor: loaded.nextCursor,
      windowCapped: previous.windowCapped || loaded.windowCapped,
      loadingMore: false,
      loadMoreError: false,
    }))
  }

  const linkState: SearchUrlState = view === 'grid' ? { ...state, view: 'grid' } : { ...state }
  const breadcrumb = categoryBreadcrumb(taxonomy.categories, state.cat ?? null)
  const category = breadcrumb[breadcrumb.length - 1] ?? null
  const filterCount = activeFilterCount(linkState)
  const sections = useMemo(() => splitSearchTimeline(activeStream.entries), [activeStream.entries])
  const hasStreamContent = activeStream.entries.length > 0 || activeStream.nextCursor !== null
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
    return cleanSearchState({ ...cleared, cat: categoryId })
  }

  function changeView(next: 'rows' | 'grid') {
    writeStoredView(next)
    if (staticPage) {
      void navigate({
        to: '.',
        search: (previous) => ({ ...previous, view: next === 'grid' ? 'grid' : undefined }),
      })
      return
    }
    void navigate({
      to: '/$locale/search',
      params: { locale },
      search: {
        ...linkState,
        mode: fullStream ? 'all' : undefined,
        view: next === 'grid' ? 'grid' : undefined,
      },
    })
  }

  const chips: ChipLink[] = []
  if (state.q) {
    chips.push({
      id: 'q',
      label: `„${state.q}“`,
      search: { ...linkState, q: undefined },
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
      search: { ...linkState, city: undefined },
      icon: <SubjectVisual slug="map-pin" size="2xs" className="shrink-0" />,
    })
  }
  if (state.priceFrom) {
    chips.push({
      id: 'priceFrom',
      label: `${t(locale, 'search.priceFrom')}: €${formatNumber(state.priceFrom, locale)}`,
      search: { ...linkState, priceFrom: undefined },
      icon: <SubjectVisual slug="price" size="2xs" className="shrink-0" />,
    })
  }
  if (state.priceTo) {
    chips.push({
      id: 'priceTo',
      label: `${t(locale, 'search.priceTo')}: €${formatNumber(state.priceTo, locale)}`,
      search: { ...linkState, priceTo: undefined },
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
      ? 'grid grid-cols-1 gap-x-5 gap-y-7 sm:grid-cols-2 xl:grid-cols-3'
      : 'flex w-full max-w-[980px] flex-col gap-3.5'

  function renderAd(ad: AdSummary, priority: boolean): ReactNode {
    if (view === 'grid') {
      return (
        <ResultCard
          key={ad.id}
          ad={ad}
          locale={locale}
          priority={priority}
          initialEnrichment={enrichments[String(ad.id)]}
          showSimilar
        />
      )
    }
    return (
      <ResultRow
        key={ad.id}
        ad={ad}
        locale={locale}
        priority={priority}
        initialEnrichment={enrichments[String(ad.id)]}
      />
    )
  }

  function renderHiddenItems(items: AdSummary[]): ReactNode {
    return <div className={listClass}>{items.map((ad) => renderAd(ad, false))}</div>
  }

  function renderHiddenSlot(segment: SearchHiddenSegment): ReactNode {
    return (
      <HiddenSegment
        key={`hidden-${segment.cursor}`}
        locale={locale}
        state={state}
        segment={segment}
        loadHidden={requestLoadHidden}
        renderItems={renderHiddenItems}
      />
    )
  }

  function renderSlots(slots: SearchTimelineSlot[], basePriority: number): ReactNode[] {
    return slots.map((slot, index) =>
      slot.kind === 'hidden' ? (
        renderHiddenSlot(slot.segment)
      ) : (
        <span key={searchTimelineSlotKey(slot)} className="contents">
          {renderAd(slot.ad, index < basePriority)}
        </span>
      ),
    )
  }

  const assistantLink = (
    <a
      href={`/${locale}/agent${buildSearchQueryString({
        ...(state.q ? { q: state.q } : {}),
        ...(state.cat ? { cat: state.cat } : {}),
        ...(state.city ? { city: state.city } : {}),
        ...(state.priceFrom ? { priceFrom: state.priceFrom } : {}),
        ...(state.priceTo ? { priceTo: state.priceTo } : {}),
      })}`}
      onClick={(event) => {
        // Keep new-tab/window clicks as normal link navigation.
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return
        }
        if (openAssistant()) event.preventDefault()
      }}
      className="border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-bold transition-colors"
    >
      <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
      {locale === 'mk' ? 'Прашај асистент' : 'Ask assistant'}
    </a>
  )

  return (
    <RowEnrichmentProvider initial={enrichments}>
      <div className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <RecentSearchRecorder locale={locale} state={state} taxonomy={taxonomy} />
        <div className="mb-4 flex flex-col gap-1.5">
          <nav
            aria-label={locale === 'mk' ? 'Патека' : 'Breadcrumb'}
            className="text-muted hidden flex-wrap items-center gap-1.5 text-xs font-semibold sm:flex"
          >
            <Link
              to="/$locale"
              params={{ locale }}
              className="hover:text-cobalt inline-flex items-center gap-1.5"
            >
              <House aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'nav.home')}
            </Link>
            <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
            <Link
              to="/$locale/search"
              params={{ locale }}
              className="hover:text-cobalt inline-flex items-center gap-1.5"
            >
              <Search aria-hidden="true" className="size-3.5 shrink-0" />
              {t(locale, 'nav.search')}
            </Link>
            {breadcrumb.map((item, index) => {
              const isLast = index === breadcrumb.length - 1
              const hubSlug = getCategoryHubSlug(item.id)
              const label = categoryOptionLabel(locale, item)
              const content = (
                <>
                  <CategoryVisual
                    categoryId={item.id}
                    title={item.title}
                    size="2xs"
                    className="shrink-0"
                  />
                  {isLast ? <span className="truncate">{label}</span> : label}
                </>
              )
              return (
                <span key={item.id} className="inline-flex items-center gap-1.5">
                  <ChevronRight aria-hidden="true" className="text-ink/25 size-3.5 shrink-0" />
                  {isLast ? (
                    <span
                      aria-current="page"
                      className="text-ink inline-flex min-w-0 items-center gap-1.5"
                    >
                      {content}
                    </span>
                  ) : hubSlug ? (
                    <Link
                      to="/$locale/c/$slug"
                      params={{ locale, slug: hubSlug }}
                      className="hover:text-cobalt inline-flex items-center gap-1.5"
                    >
                      {content}
                    </Link>
                  ) : (
                    <Link
                      to="/$locale/search"
                      params={{ locale }}
                      search={categoryState(item.id)}
                      className="hover:text-cobalt inline-flex items-center gap-1.5"
                    >
                      {content}
                    </Link>
                  )}
                </span>
              )
            })}
          </nav>

          <h1 className="text-ink text-[clamp(1.4rem,2.4vw,1.85rem)] leading-tight font-extrabold tracking-[-0.03em] text-balance break-words">
            {heading}
          </h1>
        </div>

        <div className="border-line bg-surface sticky top-16 z-30 -mx-4 mb-4 flex items-center gap-2 border-b px-4 py-2 sm:-mx-6 sm:px-6 lg:hidden">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            onClick={() => {
              setSheetFocusKeyword(false)
              setSheetOpen(true)
            }}
            className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[13px] font-extrabold transition-colors"
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {t(locale, 'search.filters')}
            {filterCount > 0 && (
              <span className="bg-surface text-cobalt grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold tabular-nums">
                {filterCount}
              </span>
            )}
          </button>
          <SearchSortTabs locale={locale} state={linkState} className="ml-auto" />
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[272px_minmax(0,1fr)]">
          <aside
            aria-label={t(locale, 'search.filters')}
            className="rounded-card border-line bg-surface hidden border p-4 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:overscroll-contain"
          >
            <h2 className="text-ink flex items-center gap-2 text-[14px] font-extrabold tracking-[-0.01em]">
              <SlidersHorizontal aria-hidden="true" className="text-cobalt size-4" />
              {t(locale, 'search.filters')}
              {filterCount > 0 && (
                <span className="bg-cobalt text-surface ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums">
                  {filterCount}
                </span>
              )}
            </h2>
            <div className="mt-4">
              <FilterForm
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
            <SavedSearchStrip locale={locale} />
            <ResultsToolbar
              locale={locale}
              state={linkState}
              view={view}
              onChangeView={changeView}
              total={result.total}
              loadedCount={sections.visibleCount}
              chips={chips}
              clearAllSearch={clearAllSearch}
              savedSearchLabel={savedSearchLabel}
            />

            {!hasStreamContent ? (
              <SearchEmpty
                locale={locale}
                state={linkState}
                assistantAction={
                  <button
                    type="button"
                    onClick={() => {
                      openAssistant({ prompt: zeroResultPrompt(locale, state.q) })
                    }}
                    className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold transition-colors"
                  >
                    <Sparkles aria-hidden="true" className="size-4 shrink-0" />
                    {locale === 'mk'
                      ? 'Побарај алтернативи со асистент'
                      : 'Ask the assistant for alternatives'}
                  </button>
                }
              />
            ) : (
              <div className="flex flex-col gap-8">
                {sections.promoted.length > 0 && (
                  <section aria-label={t(locale, 'search.promoted')}>
                    <div className="mb-3.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h2 className="text-ink inline-flex items-center gap-1.5 text-[13px] font-extrabold tracking-[-0.01em]">
                        <Flame aria-hidden="true" className="text-signal size-3.5 shrink-0" />
                        {t(locale, 'search.promoted')}
                      </h2>
                      <p className="text-muted text-xs font-medium">
                        {t(locale, 'search.promotedNote')}
                      </p>
                    </div>
                    <div className={listClass}>{renderSlots(sections.promoted, 2)}</div>
                  </section>
                )}

                {sections.organic.length > 0 && (
                  <section aria-label={t(locale, 'search.organic')}>
                    {sections.promotedAds.length > 0 && (
                      <div className="mb-3.5 flex items-center gap-3">
                        <h2 className="text-muted inline-flex shrink-0 items-center gap-1.5 text-xs font-bold">
                          <Leaf aria-hidden="true" className="size-3.5 shrink-0 opacity-70" />
                          {t(locale, 'search.organic')}
                        </h2>
                        <span aria-hidden="true" className="bg-line h-px min-w-4 flex-1" />
                      </div>
                    )}
                    <div className={listClass}>
                      {renderSlots(sections.organic, sections.promotedAds.length === 0 ? 2 : 0)}
                    </div>
                  </section>
                )}

                {sections.orphanHidden.length > 0 && (
                  <section aria-label={t(locale, 'search.results')}>
                    <div className={listClass}>
                      {sections.orphanHidden.map((segment) => renderHiddenSlot(segment))}
                    </div>
                  </section>
                )}

                {sections.organicAds.length === 0 && sections.promotedAds.length > 0 && (
                  <p className="rounded-card border-line text-muted flex items-start gap-2 border border-dashed px-5 py-4 text-sm">
                    <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {activeStream.nextCursor !== null
                        ? locale === 'mk'
                          ? 'Досега се прикажани само промотивни огласи. Вчитај повеќе за органски резултати.'
                          : 'Only promoted listings are shown so far. Load more for organic results.'
                        : locale === 'mk'
                          ? 'Прикажани се само промотивни огласи што одговараат на филтрите.'
                          : 'Only promoted listings match these filters.'}
                    </span>
                  </p>
                )}

                {!staticPage && activeStream.nextCursor !== null && (
                  <div className="flex flex-col items-center gap-2 pt-1">
                    {activeStream.loadMoreError && (
                      <p role="alert" className="text-sm font-semibold text-red-700">
                        {t(locale, 'search.loadMoreError')}
                      </p>
                    )}
                    {renderFirstContinuation &&
                    activeStream.entries.length === result.timeline.length &&
                    !activeStream.loadingMore &&
                    !activeStream.loadMoreError ? (
                      renderFirstContinuation(() => {
                        void handleLoadMore()
                      })
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          void handleLoadMore()
                        }}
                        disabled={activeStream.loadingMore}
                        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold transition-colors disabled:cursor-wait disabled:opacity-70"
                      >
                        {activeStream.loadingMore && (
                          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                        )}
                        {activeStream.loadingMore
                          ? t(locale, 'search.loadingMore')
                          : activeStream.loadMoreError
                            ? t(locale, 'common.retry')
                            : t(locale, 'search.loadMore')}
                      </button>
                    )}
                  </div>
                )}

                {!staticPage && activeStream.nextCursor === null && (
                  <output className="text-muted block text-center text-xs font-semibold">
                    {t(locale, 'search.allLoaded')}
                  </output>
                )}

                {!staticPage && activeStream.windowCapped && (
                  <p className="text-muted/80 text-center text-xs font-semibold">
                    {t(locale, 'search.windowCapped')}
                  </p>
                )}
                {discoveryPagination && (
                  <div className="flex justify-center pt-1">{discoveryPagination}</div>
                )}
                <div className="flex justify-center">{assistantLink}</div>
              </div>
            )}
          </div>
        </div>

        <FilterSheet
          open={sheetOpen}
          focusKeyword={sheetFocusKeyword}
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

function zeroResultPrompt(locale: Locale, q: string | undefined): string {
  const query = q?.trim().slice(0, 80)
  if (locale === 'mk') {
    return query
      ? `Нема резултати за „${query}“ со овие филтри. Помогни ми да најдам алтернативи.`
      : 'Нема резултати со овие филтри. Помогни ми да најдам алтернативи.'
  }
  return query
    ? `No results for “${query}” with these filters. Help me find alternatives.`
    : 'No results with these filters. Help me find alternatives.'
}
