import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown, Info, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'

import { CategoryVisual } from '#/components/CategoryVisual'
import { BrandModelField } from '#/components/filters/BrandModelField'
import { CategoryPicker } from '#/components/filters/CategoryPicker'
import { FilterControlField } from '#/components/filters/FilterControls'
import { PriceRangeField } from '#/components/filters/PriceRangeField'
import { SubjectVisual } from '#/components/SubjectVisual'
import { categoryChildren, categoryOptionLabel, groupedCities } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  composeFilterState,
  draftFromState,
  filterControlKey,
  identityControlKeys,
  identityPairForSchema,
  normalizeRangeFilterValue,
  parseFilterNumber,
  parsePriceInput,
  setDraftFilterValue,
  type FilterControl,
  type FilterDraftValues,
  type FilterSchema,
} from '#/lib/filters'
import {
  buildSearchQueryString,
  cleanSearchState,
  extractFilters,
  type SearchUrlState,
} from '#/lib/search-params'

interface FilterFormProps {
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
  schema: FilterSchema
  idPrefix: string
  variant: 'desktop' | 'sheet'
  onApplied?: () => void
}

const LIVE_DEBOUNCE_MS = 350

function hasFilterValue(control: FilterControl, filters: Record<string, string>): boolean {
  if (control.kind === 'range') return Boolean(filters[control.fromKey] || filters[control.toKey])
  return Boolean(filters[control.key])
}

function controlForChange(controls: FilterControl[], key: string): FilterControl | null {
  return (
    controls.find((control) =>
      control.kind === 'range'
        ? control.fromKey === key || control.toKey === key
        : control.key === key,
    ) ?? null
  )
}

/**
 * When live sanitization swapped inverted bounds in the URL, mirror those
 * swapped values back into the visible draft. Verification against the latest
 * draft prevents stale navigations from clobbering active typing.
 */
function reconcileSwappedDraft(
  draft: FilterDraftValues,
  state: SearchUrlState,
  schema: FilterSchema | null,
): FilterDraftValues | null {
  let next = draft
  let changed = false
  const stateFilters = extractFilters(state)

  const priceFrom = parsePriceInput(draft.priceFrom)
  const priceTo = parsePriceInput(draft.priceTo)
  if (
    priceFrom !== null &&
    priceTo !== null &&
    priceFrom > priceTo &&
    state.priceFrom === priceTo &&
    state.priceTo === priceFrom
  ) {
    const nextFrom = String(priceTo)
    const nextTo = String(priceFrom)
    if (draft.priceFrom !== nextFrom || draft.priceTo !== nextTo) {
      next = { ...next, priceFrom: nextFrom, priceTo: nextTo }
      changed = true
    }
  }

  for (const control of schema?.controls ?? []) {
    if (control.kind !== 'range') continue
    const normalizedFrom = normalizeRangeFilterValue(draft.filters[control.fromKey])
    const normalizedTo = normalizeRangeFilterValue(draft.filters[control.toKey])
    if (normalizedFrom === null || normalizedTo === null) continue
    const fromNumber = parseFilterNumber(normalizedFrom)
    const toNumber = parseFilterNumber(normalizedTo)
    if (fromNumber === null || toNumber === null || fromNumber <= toNumber) continue
    if (
      stateFilters[control.fromKey] !== normalizedTo ||
      stateFilters[control.toKey] !== normalizedFrom
    ) {
      continue
    }
    if (
      draft.filters[control.fromKey] === normalizedTo &&
      draft.filters[control.toKey] === normalizedFrom
    ) {
      continue
    }
    next = {
      ...next,
      filters: {
        ...next.filters,
        [control.fromKey]: normalizedTo,
        [control.toKey]: normalizedFrom,
      },
    }
    changed = true
  }

  return changed ? next : null
}

export function FilterForm({
  locale,
  taxonomy,
  state,
  schema,
  idPrefix,
  variant,
  onApplied,
}: FilterFormProps) {
  const navigate = useNavigate()
  const isDesktop = variant === 'desktop'
  // Keep the full schema for validation so applying other filters preserves the row selection.
  const identityPair = identityPairForSchema(schema)
  const identityKeys = identityControlKeys(schema)
  const pairIdentityKeys = identityPair
    ? new Set([identityPair.brand.key, identityPair.model.key])
    : null
  const isIdentityControl = (control: FilterControl) => identityKeys.has(filterControlKey(control))
  const standaloneIdentityControls = schema.controls.filter(
    (control) =>
      isIdentityControl(control) &&
      !(pairIdentityKeys && pairIdentityKeys.has(filterControlKey(control))),
  )
  const hasIdentity = identityKeys.size > 0
  const primaryControls = schema.controls.filter(
    (control) => control.group === 'primary' && !isIdentityControl(control),
  )
  const moreControls = schema.controls.filter(
    (control) => control.group === 'more' && !isIdentityControl(control),
  )
  const [draft, setDraft] = useState<FilterDraftValues>(() => draftFromState(state))
  const [showMore, setShowMore] = useState(() => {
    const applied = draftFromState(state).filters
    return moreControls.some((control) => hasFilterValue(control, applied))
  })
  const [categoryLoading, setCategoryLoading] = useState(false)

  const draftRef = useRef(draft)
  const stateRef = useRef(state)
  const schemaRef = useRef(schema)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const optimisticKeyRef = useRef<string | null>(null)
  const pendingKeysRef = useRef<Set<string>>(new Set())
  const stateKey = buildSearchQueryString(state)
  const lastStateKeyRef = useRef(stateKey)

  // Keep the latest draft/state/schema available to debounced timers and
  // write handlers without reading refs during render.
  useEffect(() => {
    draftRef.current = draft
  }, [draft])
  useEffect(() => {
    stateRef.current = state
  }, [state])
  useEffect(() => {
    schemaRef.current = schema
  }, [schema])

  const activeCategory = state.cat
    ? (taxonomy.categories.find((category) => category.id === state.cat) ?? null)
    : null
  const childCategories = activeCategory
    ? categoryChildren(taxonomy.categories, activeCategory.id)
    : []
  const hasChildren = childCategories.length > 0
  const activeMoreCount = moreControls.filter((control) =>
    hasFilterValue(control, draft.filters),
  ).length
  const cities = groupedCities(taxonomy)

  // Sync the local draft when the URL changes externally (chip removal, back/forward,
  // category change, reset). Local live navigations are recognised by their key so
  // typing and focus stay untouched, except swapped bounds that must mirror sanitized URL.
  useEffect(() => {
    if (!isDesktop) return
    if (stateKey === lastStateKeyRef.current) return
    lastStateKeyRef.current = stateKey
    if (optimisticKeyRef.current === stateKey) {
      optimisticKeyRef.current = null
      pendingKeysRef.current.delete(stateKey)
      const reconciled = reconcileSwappedDraft(draftRef.current, state, schemaRef.current)
      if (reconciled) {
        draftRef.current = reconciled
        setDraft(reconciled)
      }
      return
    }
    if (pendingKeysRef.current.has(stateKey)) {
      pendingKeysRef.current.delete(stateKey)
      const reconciled = reconcileSwappedDraft(draftRef.current, state, schemaRef.current)
      if (reconciled) {
        draftRef.current = reconciled
        setDraft(reconciled)
      }
      return
    }
    pendingKeysRef.current.clear()
    optimisticKeyRef.current = null
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const synced = draftFromState(state)
    draftRef.current = synced
    setDraft(synced)
  }, [isDesktop, state, stateKey])

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    },
    [],
  )

  const previousMoreCountRef = useRef(activeMoreCount)
  useEffect(() => {
    const previous = previousMoreCountRef.current
    previousMoreCountRef.current = activeMoreCount
    if (isDesktop && activeMoreCount > 0 && previous === 0) setShowMore(true)
  }, [activeMoreCount, isDesktop])

  function clearTimer() {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }

  function pushLiveDraft(nextDraft: FilterDraftValues) {
    const effective = cleanSearchState(
      composeFilterState(stateRef.current, nextDraft, schemaRef.current),
    )
    const nextKey = buildSearchQueryString(effective)
    const currentKey = buildSearchQueryString(stateRef.current)
    if (nextKey === currentKey && pendingKeysRef.current.size === 0) return
    optimisticKeyRef.current = nextKey
    pendingKeysRef.current.add(nextKey)
    void navigate({
      to: '/$locale/search',
      params: { locale },
      search: effective,
      replace: true,
      resetScroll: false,
    })
  }

  function applyLiveNow(nextDraft: FilterDraftValues) {
    if (!isDesktop) return
    clearTimer()
    pushLiveDraft(nextDraft)
  }

  function scheduleLive() {
    if (!isDesktop) return
    clearTimer()
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      pushLiveDraft(draftRef.current)
    }, LIVE_DEBOUNCE_MS)
  }

  function updateCore(field: 'q' | 'city' | 'priceFrom' | 'priceTo', value: string) {
    const nextDraft = { ...draftRef.current, [field]: value }
    draftRef.current = nextDraft
    setDraft(nextDraft)
    if (field === 'city') applyLiveNow(nextDraft)
    else scheduleLive()
  }

  function updateFilter(key: string, value: string) {
    const nextFilters = setDraftFilterValue(draftRef.current.filters, schemaRef.current, key, value)
    const nextDraft = { ...draftRef.current, filters: nextFilters }
    draftRef.current = nextDraft
    setDraft(nextDraft)
    const control = controlForChange(schemaRef.current.controls, key)
    if (control?.kind === 'select') applyLiveNow(nextDraft)
    else scheduleLive()
  }

  function updateFilters(updates: ReadonlyArray<{ key: string; value: string }>) {
    let filters = draftRef.current.filters
    for (const update of updates) {
      filters = setDraftFilterValue(filters, schemaRef.current, update.key, update.value)
    }
    const nextDraft = { ...draftRef.current, filters }
    draftRef.current = nextDraft
    setDraft(nextDraft)
    applyLiveNow(nextDraft)
  }

  async function applyCategory(categoryId: number | null) {
    clearTimer()
    setCategoryLoading(true)
    pendingKeysRef.current.clear()
    optimisticKeyRef.current = null
    try {
      const raw = composeFilterState(
        { ...stateRef.current, cat: undefined },
        { ...draftRef.current, filters: {} },
        null,
        { includeCategory: false, clearFilters: true },
      )
      if (categoryId) raw.cat = categoryId
      const effective = cleanSearchState(raw)
      await navigate({ to: '/$locale/search', params: { locale }, search: effective })
    } finally {
      setCategoryLoading(false)
    }
  }

  async function submitSearch() {
    clearTimer()
    const raw = composeFilterState(stateRef.current, draftRef.current, schemaRef.current)
    const effective = cleanSearchState(raw)
    if (isDesktop) {
      const nextKey = buildSearchQueryString(effective)
      if (
        nextKey === buildSearchQueryString(stateRef.current) &&
        pendingKeysRef.current.size === 0
      ) {
        return
      }
      optimisticKeyRef.current = nextKey
      pendingKeysRef.current.add(nextKey)
      await navigate({
        to: '/$locale/search',
        params: { locale },
        search: effective,
        replace: true,
        resetScroll: false,
      })
      return
    }
    await navigate({ to: '/$locale/search', params: { locale }, search: effective })
    onApplied?.()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitSearch()
  }

  function handleReset() {
    clearTimer()
    pendingKeysRef.current.clear()
    optimisticKeyRef.current = null
    onApplied?.()
  }

  function handleEnterKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!isDesktop || event.key !== 'Enter') return
    event.preventDefault()
    void submitSearch()
  }

  const resetSearch: SearchUrlState = {}
  if (state.sort === 'price_asc') resetSearch.sort = 'price_asc'
  if (state.view === 'grid') resetSearch.view = 'grid'

  const applyLabel = locale === 'mk' ? 'Прикажи резултати' : 'Show results'
  const resetLabel =
    locale === 'mk' ? (isDesktop ? 'Исчисти сè' : 'Исчисти') : isDesktop ? 'Clear all' : 'Clear'
  const moreLabel = locale === 'mk' ? 'Повеќе филтри' : 'More filters'
  const liveLabel =
    locale === 'mk' ? 'Резултатите се ажурираат автоматски' : 'Results update automatically'

  return (
    <form
      action={`/${locale}/search`}
      method="get"
      onSubmit={handleSubmit}
      className={cn('flex w-full min-w-0 flex-col gap-4', !isDesktop && 'min-h-full')}
      noValidate
    >
      {state.sort === 'price_asc' && <input type="hidden" name="sort" value="price_asc" />}
      {state.view === 'grid' && <input type="hidden" name="view" value="grid" />}
      {state.cat && <input type="hidden" name="cat" value={String(state.cat)} />}
      {Object.entries(draft.filters).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}

      <div className="flex flex-col gap-2">
        <CategoryPicker
          locale={locale}
          taxonomy={taxonomy}
          activeId={state.cat ?? null}
          onSelect={(categoryId) => {
            void applyCategory(categoryId)
          }}
          variant={variant === 'sheet' ? 'inline' : 'popover'}
          idPrefix={`${idPrefix}-picker`}
        />

        {!state.cat && (
          <p className="text-muted flex items-start gap-2 text-xs leading-relaxed">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {locale === 'mk'
                ? 'Избери категорија за да отвориш филтри по мерка.'
                : 'Choose a category to unlock specific filters.'}
            </span>
          </p>
        )}

        {state.cat && childCategories.length > 0 && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="text-muted p-0 text-[12px] font-bold">
              {locale === 'mk' ? 'Подкатегории' : 'Subcategories'}
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {childCategories.map((child) => {
                const label = categoryOptionLabel(locale, child)
                return (
                  <button
                    key={child.id}
                    type="button"
                    disabled={categoryLoading}
                    title={label}
                    onClick={() => {
                      void applyCategory(child.id)
                    }}
                    className="border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-[12px] font-semibold transition-colors disabled:cursor-wait disabled:opacity-60"
                  >
                    <CategoryVisual
                      categoryId={child.id}
                      title={child.title}
                      size="2xs"
                      className="shrink-0"
                    />
                    <span className="min-w-0 break-words">{label}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>
        )}

        {state.cat && schema.controls.length === 0 && hasChildren && (
          <p className="text-muted flex items-start gap-2 text-xs leading-relaxed">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {locale === 'mk'
                ? 'Избери подкатегорија за повеќе филтри.'
                : 'Choose a subcategory for more filters.'}
            </span>
          </p>
        )}
        {state.cat && schema.controls.length === 0 && !hasChildren && (
          <p className="text-muted flex items-start gap-2 text-xs leading-relaxed">
            <SlidersHorizontal aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {locale === 'mk'
                ? 'Оваа категорија нема дополнителни филтри. Користи ги основните филтри.'
                : 'This category has no extra filters. Use the common filters.'}
            </span>
          </p>
        )}
      </div>

      {!categoryLoading && (identityPair || standaloneIdentityControls.length > 0) && (
        <div className="flex flex-col gap-3.5">
          {identityPair && (
            <BrandModelField
              brand={identityPair.brand}
              model={identityPair.model}
              values={draft.filters}
              locale={locale}
              idPrefix={`${idPrefix}-brand-model`}
              onChange={(brandValue, modelValue) => {
                updateFilters([
                  { key: identityPair.brand.key, value: brandValue },
                  { key: identityPair.model.key, value: modelValue },
                ])
              }}
            />
          )}
          {standaloneIdentityControls.map((control) => {
            const controlId = filterControlKey(control)
            return (
              <FilterControlField
                key={controlId}
                control={control}
                controls={schema.controls}
                values={draft.filters}
                locale={locale}
                idPrefix={`${idPrefix}-${controlId}`}
                onChange={updateFilter}
              />
            )
          })}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`${idPrefix}-q`}
          className="text-ink inline-flex items-center gap-2 text-[13px] font-bold"
        >
          <SubjectVisual slug="search" size="2xs" className="shrink-0" />
          {locale === 'mk' ? 'Клучен збор' : 'Keyword'}
        </label>
        <input
          id={`${idPrefix}-q`}
          name="q"
          type="search"
          value={draft.q}
          onChange={(event) => updateCore('q', event.target.value)}
          onKeyDown={handleEnterKey}
          placeholder={
            hasIdentity
              ? locale === 'mk'
                ? 'Дополнителни клучни зборови…'
                : 'Additional keywords…'
              : locale === 'mk'
                ? 'Пр. Volkswagen Golf'
                : 'E.g. Volkswagen Golf'
          }
          autoComplete="off"
          className="border-line bg-surface text-ink placeholder:text-muted/70 focus:border-cobalt h-10 w-full rounded-xl border px-3 text-[13px] font-medium transition-colors"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`${idPrefix}-city`}
          className="text-ink inline-flex items-center gap-2 text-[13px] font-bold"
        >
          <SubjectVisual slug="map-pin" size="2xs" className="shrink-0" />
          {locale === 'mk' ? 'Локација' : 'Location'}
        </label>
        <span className="relative flex min-w-0 items-center">
          <select
            id={`${idPrefix}-city`}
            name="city"
            value={draft.city}
            onChange={(event) => updateCore('city', event.target.value)}
            className="border-line bg-surface text-ink focus:border-cobalt h-10 w-full appearance-none rounded-xl border pr-8 pl-3 text-[13px] font-semibold transition-colors"
          >
            <option value="">
              {locale === 'mk' ? 'Цела Македонија' : 'All of North Macedonia'}
            </option>
            {cities.map(({ root, children }) =>
              children.length === 0 ? (
                <option key={root.id} value={String(root.id)}>
                  {root.name}
                </option>
              ) : (
                <Fragment key={root.id}>
                  <option value={String(root.id)}>{root.name}</option>
                  <optgroup label={root.name}>
                    {children.map((child) => (
                      <option key={child.id} value={String(child.id)}>
                        {child.name}
                      </option>
                    ))}
                  </optgroup>
                </Fragment>
              ),
            )}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="text-muted pointer-events-none absolute right-2.5 size-4"
          />
        </span>
      </div>

      <PriceRangeField
        locale={locale}
        draft={draft}
        onChange={updateCore}
        onKeyDown={handleEnterKey}
      />

      {categoryLoading ? (
        <output className="flex flex-col gap-3.5" aria-live="polite">
          <span className="sr-only">{locale === 'mk' ? 'Се вчитува…' : 'Loading…'}</span>
          {[0, 1, 2].map((item) => (
            <div key={item} className="flex flex-col gap-1.5" aria-hidden="true">
              <span className="bg-line/80 block h-3.5 w-24 animate-pulse rounded-full" />
              <span className="bg-line/60 block h-10 w-full animate-pulse rounded-xl" />
            </div>
          ))}
        </output>
      ) : (
        <>
          {primaryControls.length > 0 && (
            <div className="flex flex-col gap-3.5">
              {primaryControls.map((control) => {
                const controlId = control.kind === 'range' ? control.fromKey : control.key
                return (
                  <div key={controlId}>
                    <FilterControlField
                      control={control}
                      controls={schema.controls}
                      values={draft.filters}
                      locale={locale}
                      idPrefix={`${idPrefix}-${controlId}`}
                      onChange={updateFilter}
                    />
                  </div>
                )
              })}
            </div>
          )}

          {moreControls.length > 0 && (
            <div className="border-line flex flex-col gap-3 border-t pt-3">
              <button
                type="button"
                aria-expanded={showMore}
                onClick={() => setShowMore((value) => !value)}
                className="text-ink hover:text-cobalt flex items-center justify-between gap-2 text-left text-[13px] font-extrabold transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {moreLabel}
                  {activeMoreCount > 0 && (
                    <span className="bg-cobalt/10 text-cobalt inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-extrabold tabular-nums">
                      {activeMoreCount}
                    </span>
                  )}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    'text-muted size-4 shrink-0 transition-transform',
                    showMore && 'rotate-180',
                  )}
                />
              </button>
              {showMore && (
                <div className="flex flex-col gap-3.5">
                  {moreControls.map((control) => {
                    const controlId = control.kind === 'range' ? control.fromKey : control.key
                    return (
                      <div key={controlId}>
                        <FilterControlField
                          control={control}
                          controls={schema.controls}
                          values={draft.filters}
                          locale={locale}
                          idPrefix={`${idPrefix}-${controlId}`}
                          onChange={updateFilter}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {isDesktop ? (
        <div className="border-line flex items-center justify-between gap-2 border-t pt-3">
          <p className="text-muted inline-flex items-center gap-1.5 text-[11px] leading-tight font-semibold">
            <span aria-hidden="true" className="bg-success size-1.5 shrink-0 rounded-full" />
            {liveLabel}
          </p>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={resetSearch}
            onClick={handleReset}
            className="text-muted hover:bg-canvas hover:text-cobalt inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[12px] font-bold transition-colors"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            {resetLabel}
          </Link>
        </div>
      ) : (
        <div className="border-line bg-surface sticky bottom-0 z-20 -mx-5 mt-auto flex flex-col gap-2 border-t px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="submit"
            disabled={categoryLoading}
            className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm font-extrabold transition-colors disabled:opacity-60"
          >
            <SlidersHorizontal aria-hidden="true" className="size-4" />
            {applyLabel}
          </button>
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={resetSearch}
            onClick={handleReset}
            className="text-muted hover:bg-canvas hover:text-cobalt inline-flex h-10 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors"
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            {resetLabel}
          </Link>
        </div>
      )}
    </form>
  )
}
