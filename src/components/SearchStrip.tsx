import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, Search } from 'lucide-react'
import type { FormEvent } from 'react'

import { getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import type { City, Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import { applySmartQuery, cleanSearchState } from '#/lib/smart-search'

export function topLevelCategories(taxonomy: Taxonomy) {
  return taxonomy.categories
    .filter((category) => category.parentId === null)
    .toSorted((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, 'mk'))
}

export function rootCities(taxonomy: Taxonomy): City[] {
  return taxonomy.cities
    .filter((city) => city.parentId === null)
    .toSorted((a, b) => {
      if (a.id === 1) return -1
      if (b.id === 1) return 1
      return a.name.localeCompare(b.name, 'mk')
    })
}

export function categoryOptionLabel(
  locale: Locale,
  category: { id: number; title: string },
): string {
  const curated = getCuratedCategory(category.id)
  return curated ? curatedCategoryTitle(curated, locale) : category.title
}

function SelectShell({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative flex min-w-0 items-center">
      {children}
      <ChevronDown
        aria-hidden="true"
        className="text-muted pointer-events-none absolute right-2.5 size-4"
      />
    </span>
  )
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
    const effective = cleanSearchState(applySmartQuery(raw, taxonomy))
    void navigate({ to: '/$locale/search', params: { locale }, search: effective })
  }

  return (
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
          defaultValue={defaultQuery}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={t(locale, 'home.searchPlaceholder')}
          className="text-ink placeholder:text-muted/75 w-full min-w-0 bg-transparent text-base font-medium outline-none"
        />
      </div>

      <div className="border-line/80 md:border-line/80 grid grid-cols-2 gap-2 border-t p-2 md:flex md:items-center md:border-t-0 md:border-l md:py-1 md:pr-1 md:pl-2">
        <SelectShell>
          <label htmlFor="strip-category" className="sr-only">
            {t(locale, 'search.category')}
          </label>
          <select
            id="strip-category"
            name="cat"
            defaultValue={defaultCategoryId ? String(defaultCategoryId) : ''}
            className="bg-canvas/70 text-ink hover:bg-canvas md:hover:bg-canvas/80 h-11 w-full appearance-none truncate rounded-xl pr-8 pl-3 text-sm font-semibold transition-colors outline-none md:w-[170px] md:rounded-full md:bg-transparent"
          >
            <option value="">{t(locale, 'search.allCategories')}</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>
                {categoryOptionLabel(locale, category)}
              </option>
            ))}
          </select>
        </SelectShell>

        <SelectShell>
          <label htmlFor="strip-city" className="sr-only">
            {t(locale, 'search.city')}
          </label>
          <select
            id="strip-city"
            name="city"
            defaultValue={defaultCityId ? String(defaultCityId) : ''}
            className="bg-canvas/70 text-ink hover:bg-canvas md:hover:bg-canvas/80 h-11 w-full appearance-none truncate rounded-xl pr-8 pl-3 text-sm font-semibold transition-colors outline-none md:w-[160px] md:rounded-full md:bg-transparent"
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
          className="bg-cobalt text-surface hover:bg-cobalt-deep col-span-2 inline-flex h-11 items-center justify-center gap-2 rounded-full px-6 text-sm font-extrabold shadow-[0_2px_0_0_#101417] transition-all hover:-translate-y-0.5 active:translate-y-0 md:col-span-1 md:h-12 md:px-7"
        >
          {t(locale, 'home.searchButton')}
        </button>
      </div>
    </form>
  )
}
