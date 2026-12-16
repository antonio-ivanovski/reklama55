/* oxlint-disable jsx-a11y/prefer-tag-over-role, jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/click-events-have-key-events -- search suggestion listbox uses li options driven by the combobox input keyboard handling */
import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, LayoutGrid, MapPin, Search, Sparkles, type LucideIcon } from 'lucide-react'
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
import { categoryOptionLabel, rootCities, topLevelCategories } from '#/lib/categories'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { cleanSearchState, type SearchUrlState } from '#/lib/search-params'
import { getSearchSuggestions, type SearchSuggestion } from '#/lib/search-suggestions'

export { categoryOptionLabel, rootCities, topLevelCategories }

function SelectShell({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="relative flex min-w-0 items-center">
      <Icon
        aria-hidden="true"
        className="text-muted pointer-events-none absolute left-2.5 z-10 size-3.5"
      />
      {children}
      <ChevronDown
        aria-hidden="true"
        className="text-muted pointer-events-none absolute right-2 size-3.5"
      />
    </span>
  )
}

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

interface SearchStripProps {
  locale: Locale
  taxonomy: Taxonomy
  defaultQuery?: string
  defaultCategoryId?: number | null
  defaultCityId?: number | null
}

export function SearchStrip({
  locale,
  taxonomy,
  defaultQuery = '',
  defaultCategoryId = null,
  defaultCityId = null,
}: SearchStripProps) {
  const categories = topLevelCategories(taxonomy)
  const cities = rootCities(taxonomy)
  const navigate = useNavigate()

  const [query, setQuery] = useState(defaultQuery)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const listId = 'search-strip-suggestions'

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

  function selectSuggestion(suggestion: SearchSuggestion) {
    setQuery(suggestionLabel(suggestion))
    closeSuggestions()
    void navigate({ to: '/$locale/search', params: { locale }, search: suggestion.search })
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const raw: SearchUrlState = {}
    const qEntry = form.get('q')
    const q = typeof qEntry === 'string' ? qEntry.trim() : ''
    const cat = Number(form.get('cat') ?? '')
    const city = Number(form.get('city') ?? '')
    if (q) raw.q = q
    if (Number.isInteger(cat) && cat > 0) raw.cat = cat
    if (Number.isInteger(city) && city > 0) raw.city = city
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
        className="border-ink bg-surface shadow-card focus-within:shadow-lift rounded-[22px] border-2 p-2 transition-shadow md:flex md:items-center md:rounded-full"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 md:py-2">
          <Search aria-hidden="true" className="text-cobalt size-5 shrink-0" />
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
              setQuery(event.target.value)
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
            className="text-ink placeholder:text-muted/75 w-full min-w-0 bg-transparent text-base font-medium"
          />
        </div>

        <div className="border-line/80 md:border-line/80 grid grid-cols-2 gap-2 border-t p-2 md:flex md:items-center md:border-t-0 md:border-l md:py-1 md:pr-1 md:pl-2">
          <SelectShell icon={LayoutGrid}>
            <label htmlFor="strip-category" className="sr-only">
              {t(locale, 'search.category')}
            </label>
            <select
              id="strip-category"
              name="cat"
              defaultValue={defaultCategoryId ? String(defaultCategoryId) : ''}
              onFocus={closeSuggestions}
              className="bg-canvas/70 text-ink hover:bg-canvas md:hover:bg-canvas/80 h-11 w-full appearance-none truncate rounded-xl pr-7 pl-8 text-sm font-semibold transition-colors md:w-[185px] md:rounded-full md:bg-transparent"
            >
              <option value="">{t(locale, 'search.allCategories')}</option>
              {categories.map((category) => (
                <option key={category.id} value={String(category.id)}>
                  {categoryOptionLabel(locale, category)}
                </option>
              ))}
            </select>
          </SelectShell>

          <SelectShell icon={MapPin}>
            <label htmlFor="strip-city" className="sr-only">
              {t(locale, 'search.city')}
            </label>
            <select
              id="strip-city"
              name="city"
              defaultValue={defaultCityId ? String(defaultCityId) : ''}
              onFocus={closeSuggestions}
              className="bg-canvas/70 text-ink hover:bg-canvas md:hover:bg-canvas/80 h-11 w-full appearance-none truncate rounded-xl pr-7 pl-8 text-sm font-semibold transition-colors md:w-[175px] md:rounded-full md:bg-transparent"
            >
              <option value="">{t(locale, 'search.allCities')}</option>
              {cities.map((city) => (
                <option key={city.id} value={String(city.id)}>
                  {city.name}
                </option>
              ))}
            </select>
          </SelectShell>

          <button
            type="submit"
            onFocus={closeSuggestions}
            className="bg-cobalt text-surface hover:bg-cobalt-deep col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-extrabold shadow-[0_2px_0_0_#101417] transition-[transform,background-color] hover:-translate-y-0.5 active:translate-y-0 md:col-span-1 md:h-12 md:px-7"
          >
            <Search aria-hidden="true" className="size-4 shrink-0" />
            {t(locale, 'home.searchButton')}
          </button>
        </div>
      </form>

      <div className="mt-2 flex justify-end">
        <a
          href={`/${locale}/agent${query.trim() ? `?q=${encodeURIComponent(query.trim().slice(0, 80))}` : ''}`}
          className="border-ink/15 bg-surface text-ink hover:border-ink hover:bg-butter/60 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors"
        >
          <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
          {locale === 'mk' ? 'Прашај го асистентот' : 'Ask the assistant'}
        </a>
      </div>

      {showPanel && (
        <div className="border-ink/15 bg-surface shadow-lift absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border p-2">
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
  )
}
