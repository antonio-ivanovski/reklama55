import { Link, useNavigate } from '@tanstack/react-router'
import {
  Banknote,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Info,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { CategoryIcon } from '#/components/CategoryIcon'
import { FilterIconChip } from '#/components/FilterIcon'
import { CategoryPicker } from '#/components/filters/CategoryPicker'
import { FilterControlField } from '#/components/filters/FilterControls'
import { categoryIconFor } from '#/lib/catalog'
import { categoryChildren, categoryOptionLabel, rootCities } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  composeFilterState,
  draftFromState,
  setDraftFilterValue,
  type FilterControl,
  type FilterDraftValues,
  type FilterSchema,
} from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'
import { applySmartQuery, cleanSearchState } from '#/lib/smart-search'

interface FilterFormProps {
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
  schema: FilterSchema
  idPrefix: string
  variant: 'desktop' | 'sheet'
  onApplied?: () => void
}

function hasFilterValue(control: FilterControl, filters: Record<string, string>): boolean {
  if (control.kind === 'range') return Boolean(filters[control.fromKey] || filters[control.toKey])
  return Boolean(filters[control.key])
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
  const [draft, setDraft] = useState<FilterDraftValues>(() => draftFromState(state))
  const [showMore, setShowMore] = useState(() => {
    const applied = draftFromState(state).filters
    return schema.controls.some(
      (control) => control.group === 'more' && hasFilterValue(control, applied),
    )
  })
  const [showAllChildren, setShowAllChildren] = useState(false)
  const [categoryLoading, setCategoryLoading] = useState(false)

  const activeCategory = state.cat
    ? (taxonomy.categories.find((category) => category.id === state.cat) ?? null)
    : null
  const children = activeCategory ? categoryChildren(taxonomy.categories, activeCategory.id) : []
  const visibleChildren = showAllChildren ? children : children.slice(0, 10)
  const primaryControls = schema.controls.filter((control) => control.group === 'primary')
  const moreControls = schema.controls.filter((control) => control.group === 'more')
  const activeMoreCount = moreControls.filter((control) =>
    hasFilterValue(control, draft.filters),
  ).length
  const cities = rootCities(taxonomy)

  function updateCore(field: 'q' | 'city' | 'priceFrom' | 'priceTo', value: string) {
    setDraft((current) => ({ ...current, [field]: value }))
  }

  function updateFilter(key: string, value: string) {
    setDraft((current) => ({
      ...current,
      filters: setDraftFilterValue(current.filters, schema, key, value),
    }))
  }

  async function applyCategory(categoryId: number | null) {
    setCategoryLoading(true)
    try {
      const raw = composeFilterState(
        { ...state, cat: undefined },
        { ...draft, filters: {} },
        null,
        { includeCategory: false, clearFilters: true },
      )
      if (categoryId) raw.cat = categoryId
      const effective = cleanSearchState(applySmartQuery(raw, taxonomy))
      await navigate({ to: '/$locale/search', params: { locale }, search: effective })
    } finally {
      setCategoryLoading(false)
    }
  }

  async function submitSearch() {
    const raw = composeFilterState(state, draft, schema)
    const effective = cleanSearchState(applySmartQuery(raw, taxonomy))
    await navigate({ to: '/$locale/search', params: { locale }, search: effective })
    onApplied?.()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submitSearch()
  }

  const resetSearch: SearchUrlState = {}
  if (state.sort === 'price_asc') resetSearch.sort = 'price_asc'
  if (state.view === 'grid') resetSearch.view = 'grid'

  const applyLabel = locale === 'mk' ? 'Прикажи резултати' : 'Show results'
  const resetLabel = locale === 'mk' ? 'Исчисти' : 'Clear'
  const moreLabel = locale === 'mk' ? 'Уште филтри' : 'More filters'
  const subcategoriesLabel = locale === 'mk' ? 'Подкатегории' : 'Subcategories'

  return (
    <form
      action={`/${locale}/search`}
      method="get"
      onSubmit={handleSubmit}
      className="flex min-w-0 flex-col gap-5"
      noValidate
    >
      {state.sort === 'price_asc' && <input type="hidden" name="sort" value="price_asc" />}
      {state.view === 'grid' && <input type="hidden" name="view" value="grid" />}
      {state.cat && <input type="hidden" name="cat" value={String(state.cat)} />}
      {Object.entries(draft.filters).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}

      <div className="flex flex-col gap-2.5">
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

        {children.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-muted inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] uppercase">
              <FolderTree aria-hidden="true" className="size-3.5 shrink-0" />
              {subcategoriesLabel}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {visibleChildren.map((child) => {
                const childIcon = categoryIconFor(child.id, child.title).icon
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => {
                      void applyCategory(child.id)
                    }}
                    className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-[13px] font-semibold transition-colors"
                  >
                    <CategoryIcon name={childIcon} className="text-ink/65 size-3.5 shrink-0" />
                    <span className="max-w-[22ch] truncate">
                      {categoryOptionLabel(locale, child)}
                    </span>
                    <ChevronRight aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                  </button>
                )
              })}
              {children.length > 10 && (
                <button
                  type="button"
                  aria-expanded={showAllChildren}
                  onClick={() => setShowAllChildren((value) => !value)}
                  className="text-muted hover:text-ink inline-flex items-center gap-1 px-2 py-1.5 text-[13px] font-bold underline underline-offset-4"
                >
                  {showAllChildren
                    ? locale === 'mk'
                      ? 'Помалку'
                      : 'Show less'
                    : locale === 'mk'
                      ? `Уште ${children.length - 10}`
                      : `${children.length - 10} more`}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'size-3.5 shrink-0 transition-transform',
                      showAllChildren && 'rotate-180',
                    )}
                  />
                </button>
              )}
            </div>
          </div>
        )}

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

        {state.cat && schema.controls.length === 0 && children.length > 0 && (
          <p className="border-ink/10 bg-canvas/70 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed font-medium">
            <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {locale === 'mk'
                ? 'Избери подкатегорија за повеќе филтри.'
                : 'Choose a subcategory for more filters.'}
            </span>
          </p>
        )}
        {state.cat && schema.controls.length === 0 && children.length === 0 && (
          <p className="border-ink/10 bg-canvas/70 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed font-medium">
            <SlidersHorizontal aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {locale === 'mk'
                ? 'Оваа категорија нема дополнителни филтри. Користи ги основните филтри.'
                : 'This category has no extra filters. Use the common filters.'}
            </span>
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor={`${idPrefix}-q`}
          className="text-ink inline-flex items-center gap-2 text-sm font-bold"
        >
          <FilterIconChip icon={Search} tone="cobalt" size="sm" />
          {locale === 'mk' ? 'Клучен збор' : 'Keyword'}
        </label>
        <input
          id={`${idPrefix}-q`}
          name="q"
          type="search"
          value={draft.q}
          onChange={(event) => updateCore('q', event.target.value)}
          placeholder={locale === 'mk' ? 'Пр. Volkswagen Golf' : 'E.g. Volkswagen Golf'}
          autoComplete="off"
          className="border-line bg-surface text-ink placeholder:text-muted/70 focus:border-cobalt h-12 w-full rounded-xl border px-3.5 text-base font-medium transition-colors outline-none"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label
          htmlFor={`${idPrefix}-city`}
          className="text-ink inline-flex items-center gap-2 text-sm font-bold"
        >
          <FilterIconChip icon={MapPin} tone="mint" size="sm" />
          {locale === 'mk' ? 'Локација' : 'Location'}
        </label>
        <span className="relative flex min-w-0 items-center">
          <select
            id={`${idPrefix}-city`}
            name="city"
            value={draft.city}
            onChange={(event) => updateCore('city', event.target.value)}
            className="border-line bg-surface text-ink focus:border-cobalt h-12 w-full appearance-none rounded-xl border pr-9 pl-3.5 text-sm font-semibold transition-colors outline-none"
          >
            <option value="">
              {locale === 'mk' ? 'Цела Македонија' : 'All of North Macedonia'}
            </option>
            {cities.map((city) => (
              <option key={city.id} value={String(city.id)}>
                {city.name}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="text-muted pointer-events-none absolute right-3 size-4"
          />
        </span>
      </div>

      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="text-ink mb-2 text-sm font-bold">
          <span className="inline-flex items-center gap-2">
            <FilterIconChip icon={Banknote} tone="butter" size="sm" />
            {locale === 'mk' ? 'Цена (€)' : 'Price (€)'}
          </span>
        </legend>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-xs font-semibold">
              {locale === 'mk' ? 'Од' : 'From'}
            </span>
            <input
              name="priceFrom"
              type="number"
              inputMode="numeric"
              min={0}
              step={50}
              value={draft.priceFrom}
              onChange={(event) => updateCore('priceFrom', event.target.value)}
              placeholder="0"
              className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-11 w-full rounded-xl border px-3.5 text-sm font-semibold tabular-nums transition-colors outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-xs font-semibold">
              {locale === 'mk' ? 'До' : 'To'}
            </span>
            <input
              name="priceTo"
              type="number"
              inputMode="numeric"
              min={0}
              step={50}
              value={draft.priceTo}
              onChange={(event) => updateCore('priceTo', event.target.value)}
              placeholder="∞"
              className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-11 w-full rounded-xl border px-3.5 text-sm font-semibold tabular-nums transition-colors outline-none"
            />
          </label>
        </div>
      </fieldset>

      {categoryLoading ? (
        <output className="flex flex-col gap-4" aria-live="polite">
          <span className="sr-only">{locale === 'mk' ? 'Се вчитува…' : 'Loading…'}</span>
          {[0, 1, 2].map((item) => (
            <div key={item} className="flex flex-col gap-2" aria-hidden="true">
              <span className="bg-line/80 block h-3.5 w-24 animate-pulse rounded-full" />
              <span className="bg-line/60 block h-10 w-full animate-pulse rounded-xl" />
            </div>
          ))}
        </output>
      ) : (
        <>
          {primaryControls.length > 0 && (
            <div className="border-line/70 flex flex-col gap-5 border-t pt-5">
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
            <div className="border-line/70 flex flex-col gap-4 border-t pt-4">
              <button
                type="button"
                aria-expanded={showMore}
                onClick={() => setShowMore((value) => !value)}
                className="text-ink hover:text-cobalt flex items-center justify-between gap-2 text-left text-sm font-extrabold transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal aria-hidden="true" className="text-muted size-4 shrink-0" />
                  {moreLabel}
                  {activeMoreCount > 0 && (
                    <span className="bg-ink text-surface ml-1 inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-extrabold">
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
                <div className="flex flex-col gap-5">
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

      <div
        className={cn(
          'flex flex-col gap-2.5',
          variant === 'sheet'
            ? 'border-line bg-surface sticky bottom-0 z-20 -mx-5 mt-1 border-t px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]'
            : 'border-line/70 border-t pt-4',
        )}
      >
        <button
          type="submit"
          disabled={categoryLoading}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors disabled:opacity-60"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {applyLabel}
        </button>
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={resetSearch}
          onClick={() => onApplied?.()}
          className="text-muted hover:bg-canvas hover:text-ink inline-flex h-10 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {resetLabel}
        </Link>
      </div>
    </form>
  )
}
