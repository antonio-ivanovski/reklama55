/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- search suggestion listbox uses li options driven by the combobox input keyboard handling */
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, LoaderCircle, MapPin, Search } from 'lucide-react'
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'

import { BrandLogo } from '#/components/BrandLogo'
import { CategoryVisualTile } from '#/components/CategoryVisual'
import { BrandModelField } from '#/components/filters/BrandModelField'
import { CategoryPicker } from '#/components/filters/CategoryPicker'
import { FilterControlField } from '#/components/filters/FilterControls'
import { PriceRangeField } from '#/components/filters/PriceRangeField'
import {
  categoryChildren,
  categoryOptionLabel,
  rootCities,
  topLevelCategories,
} from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  composeFilterState,
  filterControlKey,
  identityControlKeys,
  identityPairForSchema,
  sanitizeFiltersWithSchema,
  setDraftFilterValue,
  type FilterControl,
  type FilterSchema,
} from '#/lib/filters'
import { t } from '#/lib/i18n'
import { cleanSearchState } from '#/lib/search-params'
import { getSearchSuggestions, type SearchSuggestion } from '#/lib/search-suggestions'
import { getFilterSchemaData } from '#/server/public.functions'

export { categoryOptionLabel, rootCities, topLevelCategories }

interface SuggestionGroup {
  type: SearchSuggestion['type']
  entries: Array<{ suggestion: SearchSuggestion; index: number }>
}

function groupSuggestions(suggestions: SearchSuggestion[]): SuggestionGroup[] {
  const groups: SuggestionGroup[] = []
  suggestions.forEach((suggestion, index) => {
    const last = groups[groups.length - 1]
    if (last && last.type === suggestion.type) last.entries.push({ suggestion, index })
    else groups.push({ type: suggestion.type, entries: [{ suggestion, index }] })
  })
  return groups
}

const GROUP_LABEL: Record<SearchSuggestion['type'], { mk: string; en: string }> = {
  category: { mk: 'Категории', en: 'Categories' },
  brand: { mk: 'Брендови', en: 'Brands' },
  city: { mk: 'Градови', en: 'Cities' },
}

function suggestionKey(suggestion: SearchSuggestion): string {
  if (suggestion.type === 'category') return `category-${suggestion.id}`
  if (suggestion.type === 'brand') return `brand-${suggestion.slug}`
  return `city-${suggestion.id}`
}

function suggestionLabel(suggestion: SearchSuggestion): string {
  if (suggestion.type === 'category') return suggestion.label
  return suggestion.name
}

type LoadFilterSchema = (categoryId: number, signal?: AbortSignal) => Promise<FilterSchema>

async function defaultLoadFilterSchema(
  categoryId: number,
  signal?: AbortSignal,
): Promise<FilterSchema> {
  const { schema } = await getFilterSchemaData({ data: { catId: categoryId }, signal })
  return schema
}

interface SearchStripProps {
  locale: Locale
  taxonomy: Taxonomy
  defaultQuery?: string
  defaultCategoryId?: number | null
  defaultCityId?: number | null
  /** Controlled keyword value when a parent places the assistant entry elsewhere. */
  query?: string
  onQueryChange?: (query: string) => void
  /** Test seam; production loads live schemas through the public server function. */
  loadFilterSchema?: LoadFilterSchema
}

function tailoredControls(schema: FilterSchema | null) {
  if (!schema) return { identityPair: null, standaloneIdentity: [], primary: [] }
  const identityPair = identityPairForSchema(schema)
  const identityKeys = identityControlKeys(schema)
  const pairKeys = identityPair ? new Set([identityPair.brand.key, identityPair.model.key]) : null
  const isIdentity = (control: FilterControl) =>
    control.kind === 'select' && identityKeys.has(control.key)
  const standaloneIdentity = schema.controls.filter(
    (control) =>
      control.kind === 'select' &&
      identityKeys.has(control.key) &&
      !(pairKeys && pairKeys.has(control.key)),
  )
  const primary = schema.controls.filter(
    (control) => control.group === 'primary' && !isIdentity(control),
  )
  return { identityPair, standaloneIdentity, primary }
}

export function SearchStrip({
  locale,
  taxonomy,
  defaultQuery = '',
  defaultCategoryId = null,
  defaultCityId = null,
  query: controlledQuery,
  onQueryChange,
  loadFilterSchema = defaultLoadFilterSchema,
}: SearchStripProps) {
  const cities = rootCities(taxonomy)
  const navigate = useNavigate()

  const [uncontrolledQuery, setUncontrolledQuery] = useState(defaultQuery)
  const query = controlledQuery ?? uncontrolledQuery
  const [categoryId, setCategoryId] = useState<number | null>(defaultCategoryId)
  const [cityId, setCityId] = useState<number | null>(defaultCityId)
  const [prices, setPrices] = useState({ priceFrom: '', priceTo: '' })
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const listId = 'search-strip-suggestions'

  const schemaQuery = useQuery({
    queryKey: ['home-search-filter-schema', categoryId] as const,
    queryFn: ({ signal }) => {
      if (categoryId == null) return Promise.resolve<FilterSchema | null>(null)
      return loadFilterSchema(categoryId, signal)
    },
    enabled: categoryId != null,
    staleTime: 5 * 60_000,
    retry: 1,
  })
  const schema =
    categoryId != null && schemaQuery.data?.categoryId === categoryId ? schemaQuery.data : null
  const schemaLoading = categoryId != null && schemaQuery.isPending
  const schemaError = categoryId != null && schemaQuery.isError
  const tailored = useMemo(() => tailoredControls(schema), [schema])
  const identityPair = tailored.identityPair
  const hasTailored =
    Boolean(identityPair) || tailored.standaloneIdentity.length > 0 || tailored.primary.length > 0
  const activeFilters = useMemo(() => sanitizeFiltersWithSchema(filters, schema), [filters, schema])

  const selectedCategory =
    categoryId != null
      ? (taxonomy.categories.find((category) => category.id === categoryId) ?? null)
      : null
  const hasChildren = selectedCategory
    ? categoryChildren(taxonomy.categories, selectedCategory.id).length > 0
    : false
  const emptyCategoryHint = hasChildren
    ? locale === 'mk'
      ? 'Избери подкатегорија за повеќе филтри.'
      : 'Choose a subcategory for more filters.'
    : schema && schema.controls.length === 0
      ? locale === 'mk'
        ? 'Оваа категорија нема дополнителни филтри.'
        : 'This category has no extra filters.'
      : null

  const suggestions = useMemo(
    () => getSearchSuggestions(query, taxonomy, locale),
    [query, taxonomy, locale],
  )
  const groups = useMemo(() => groupSuggestions(suggestions), [suggestions])
  const showPanel = open && suggestions.length > 0
  const safeActiveIndex = activeIndex >= 0 && activeIndex < suggestions.length ? activeIndex : -1
  const activeOptionId =
    showPanel && safeActiveIndex >= 0 ? `${listId}-option-${safeActiveIndex}` : undefined

  useEffect(() => {
    if (!open) return undefined
    function handlePointer(event: MouseEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) {
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  function closeSuggestions() {
    setOpen(false)
    setActiveIndex(-1)
  }

  function updateQuery(next: string) {
    if (controlledQuery === undefined) setUncontrolledQuery(next)
    onQueryChange?.(next)
  }

  function selectSuggestion(suggestion: SearchSuggestion) {
    updateQuery(suggestionLabel(suggestion))
    closeSuggestions()
    void navigate({ to: '/$locale/search', params: { locale }, search: suggestion.search })
  }

  function selectCategory(nextCategoryId: number | null) {
    if (nextCategoryId === categoryId) return
    setCategoryId(nextCategoryId)
    setFilters({})
    if (nextCategoryId === null) setPrices({ priceFrom: '', priceTo: '' })
  }

  function updateFilters(updates: ReadonlyArray<{ key: string; value: string }>) {
    setFilters((current) => {
      let next = current
      for (const update of updates) {
        next = setDraftFilterValue(next, schema, update.key, update.value)
      }
      return next
    })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const raw = composeFilterState(
      categoryId ? { cat: categoryId } : {},
      { q: query, city: String(cityId ?? ''), filters, ...prices },
      schema,
    )
    const effective = cleanSearchState(raw)
    closeSuggestions()
    void navigate({ to: '/$locale/search', params: { locale }, search: effective })
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      if (suggestions.length === 0) return
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => (current + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp') {
      if (suggestions.length === 0) return
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => (current <= 0 ? suggestions.length - 1 : current - 1))
    } else if (event.key === 'Enter') {
      if (!showPanel || safeActiveIndex < 0) return
      const selected = suggestions[safeActiveIndex]
      if (!selected) return
      event.preventDefault()
      selectSuggestion(selected)
    } else if (event.key === 'Escape') {
      if (!showPanel) return
      event.preventDefault()
      closeSuggestions()
    }
  }

  const idPrefix = schema ? `home-search-${schema.categoryId}` : 'home-search'

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && rootRef.current?.contains(next)) return
        closeSuggestions()
      }}
    >
      <form
        action={`/${locale}/search`}
        method="get"
        onSubmit={handleSubmit}
        aria-label={t(locale, 'home.searchLabel')}
        className="border-line bg-surface rounded-card border p-1.5 sm:p-2.5"
      >
        {categoryId != null && <input type="hidden" name="cat" value={categoryId} />}
        {Object.entries(activeFilters).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}

        <div className="flex flex-col gap-1.5 sm:gap-2 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1 px-1.5">
            <div className="flex min-h-11 items-center gap-2">
              <Search aria-hidden="true" className="text-muted size-[18px] shrink-0" />
              <label htmlFor="strip-query" className="sr-only">
                {t(locale, 'home.searchLabel')}
              </label>
              <input
                id="strip-query"
                name="q"
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={showPanel}
                aria-controls={showPanel ? listId : undefined}
                aria-activedescendant={activeOptionId}
                value={query}
                onChange={(event) => {
                  updateQuery(event.target.value)
                  setActiveIndex(-1)
                  setOpen(true)
                }}
                onFocus={() => {
                  if (query.trim()) setOpen(true)
                }}
                onClick={() => {
                  if (query.trim()) setOpen(true)
                }}
                onKeyDown={handleInputKeyDown}
                autoComplete="off"
                enterKeyHint="search"
                placeholder={t(locale, 'home.searchPlaceholder')}
                className="text-ink placeholder:text-muted/75 h-11 w-full min-w-0 bg-transparent text-[15px] font-medium"
              />
            </div>

            {showPanel && (
              <div className="border-line bg-surface shadow-lift rounded-card absolute inset-x-0 top-full z-40 mt-1 overflow-hidden border p-2">
                <ul
                  id={listId}
                  role="listbox"
                  aria-label={locale === 'mk' ? 'Предлози за пребарување' : 'Search suggestions'}
                  className="max-h-[min(420px,60vh)] overflow-y-auto"
                >
                  {groups.map((group) => (
                    <Fragment key={group.type}>
                      <li
                        role="presentation"
                        className="text-muted px-2.5 pt-2 pb-1 text-[10px] font-extrabold tracking-[0.14em] uppercase"
                      >
                        {GROUP_LABEL[group.type][locale]}
                      </li>
                      {group.entries.map(({ suggestion, index }) => {
                        const isActive = index === safeActiveIndex
                        return (
                          <li
                            key={suggestionKey(suggestion)}
                            id={`${listId}-option-${index}`}
                            role="option"
                            aria-selected={isActive}
                            onMouseEnter={() => setActiveIndex(index)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => selectSuggestion(suggestion)}
                            className={cn(
                              'flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                              isActive ? 'bg-canvas' : 'hover:bg-canvas/70',
                            )}
                          >
                            {suggestion.type === 'category' && (
                              <>
                                <CategoryVisualTile
                                  categoryId={suggestion.id}
                                  title={suggestion.label}
                                  tone={suggestion.tone}
                                  className="size-7 rounded-full"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="text-ink block truncate font-semibold">
                                    {suggestion.label}
                                  </span>
                                  {suggestion.path.includes('›') && (
                                    <span className="text-muted mt-0.5 block truncate text-[11px] font-medium">
                                      {suggestion.path.split(' › ').slice(0, -1).join(' › ')}
                                    </span>
                                  )}
                                </span>
                              </>
                            )}
                            {suggestion.type === 'brand' && (
                              <>
                                <span className="border-line bg-canvas text-ink grid size-7 shrink-0 place-items-center rounded-full border">
                                  <BrandLogo name={suggestion.brandLabel} size="sm" />
                                </span>
                                <span className="text-ink min-w-0 flex-1 truncate font-semibold">
                                  {suggestion.name}
                                </span>
                              </>
                            )}
                            {suggestion.type === 'city' && (
                              <>
                                <span className="border-line bg-canvas text-muted grid size-7 shrink-0 place-items-center rounded-full border">
                                  <MapPin aria-hidden="true" className="size-3.5" />
                                </span>
                                <span className="text-ink min-w-0 flex-1 truncate font-semibold">
                                  {suggestion.name}
                                </span>
                              </>
                            )}
                          </li>
                        )
                      })}
                    </Fragment>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:gap-2 lg:flex lg:items-center">
            <div
              className="col-span-2 min-w-0 sm:col-span-1 lg:w-[220px]"
              onFocusCapture={closeSuggestions}
            >
              <CategoryPicker
                locale={locale}
                taxonomy={taxonomy}
                activeId={categoryId}
                onSelect={selectCategory}
                variant="popover"
                idPrefix="strip-category"
              />
            </div>

            <div className="relative min-w-0 lg:w-[230px]" onFocusCapture={closeSuggestions}>
              <MapPin
                aria-hidden="true"
                className="text-muted pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
              />
              <label htmlFor="strip-city" className="sr-only">
                {t(locale, 'search.city')}
              </label>
              <select
                id="strip-city"
                name="city"
                value={cityId != null ? String(cityId) : ''}
                onChange={(event) => {
                  const next = Number(event.target.value)
                  setCityId(Number.isInteger(next) && next > 0 ? next : null)
                }}
                className="border-line bg-surface text-ink hover:border-ink focus:border-cobalt h-11 w-full appearance-none truncate rounded-xl border pr-8 pl-8 text-[13px] font-semibold transition-colors"
              >
                <option value="">{t(locale, 'search.allCities')}</option>
                {cities.map((city) => (
                  <option key={city.id} value={String(city.id)}>
                    {city.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="text-muted pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2"
              />
            </div>

            <button
              type="submit"
              onFocus={closeSuggestions}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold whitespace-nowrap transition-colors sm:px-6"
            >
              <Search aria-hidden="true" className="size-4 shrink-0" />
              {t(locale, 'home.searchButton')}
            </button>
          </div>
        </div>

        {categoryId != null && (
          <fieldset className="border-line m-0 mt-2.5 min-w-0 border-t pt-3">
            <legend className="sr-only">
              {locale === 'mk'
                ? 'Филтри за избраната категорија'
                : 'Filters for the selected category'}
            </legend>
            <div className="mb-2 max-w-sm">
              <PriceRangeField
                locale={locale}
                draft={prices}
                onChange={(field, value) => setPrices((prev) => ({ ...prev, [field]: value }))}
              />
            </div>
            {schemaLoading && (
              <p
                role="status"
                className="text-muted flex items-center gap-2 px-1 text-xs font-medium"
              >
                <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
                {locale === 'mk' ? 'Се вчитуваат филтрите…' : 'Loading filters…'}
              </p>
            )}
            {!schemaLoading && schemaError && (
              <div role="status" className="flex flex-wrap items-center gap-2 px-1">
                <span className="text-muted text-xs font-medium">
                  {locale === 'mk' ? 'Филтрите не се достапни.' : 'Filters are unavailable.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void schemaQuery.refetch()
                  }}
                  className="border-line bg-surface text-ink hover:border-ink inline-flex min-h-11 items-center rounded-full border px-3 text-xs font-bold transition-colors md:min-h-9"
                >
                  {locale === 'mk' ? 'Обиди се повторно' : 'Try again'}
                </button>
              </div>
            )}
            {!schemaLoading && !schemaError && schema && (
              <>
                {hasTailored ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {identityPair && (
                      <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                        <BrandModelField
                          brand={identityPair.brand}
                          model={identityPair.model}
                          values={filters}
                          locale={locale}
                          idPrefix={`${idPrefix}-brand-model`}
                          onChange={(brandValue, modelValue) => {
                            updateFilters([
                              { key: identityPair.brand.key, value: brandValue },
                              { key: identityPair.model.key, value: modelValue },
                            ])
                          }}
                        />
                      </div>
                    )}
                    {tailored.standaloneIdentity.map((control) => (
                      <FilterControlField
                        key={filterControlKey(control)}
                        control={control}
                        controls={schema.controls}
                        values={filters}
                        locale={locale}
                        idPrefix={idPrefix}
                        onChange={(key, value) => updateFilters([{ key, value }])}
                      />
                    ))}
                    {tailored.primary.map((control) => (
                      <FilterControlField
                        key={filterControlKey(control)}
                        control={control}
                        controls={schema.controls}
                        values={filters}
                        locale={locale}
                        idPrefix={idPrefix}
                        onChange={(key, value) => updateFilters([{ key, value }])}
                      />
                    ))}
                  </div>
                ) : (
                  emptyCategoryHint && (
                    <p className="text-muted px-1 text-xs leading-relaxed font-medium">
                      {emptyCategoryHint}
                    </p>
                  )
                )}
              </>
            )}
          </fieldset>
        )}
      </form>
    </div>
  )
}
