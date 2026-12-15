import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { FormEvent } from 'react'

import type { Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import { applySmartQuery, cleanSearchState } from '#/lib/smart-search'

import { categoryOptionLabel, rootCities, topLevelCategories } from './SearchStrip'

interface FilterFormProps {
  locale: Locale
  taxonomy: Taxonomy
  state: SearchUrlState
  idPrefix: string
}

function SelectShell({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative flex min-w-0 items-center">
      {children}
      <ChevronDown
        aria-hidden="true"
        className="text-muted pointer-events-none absolute right-3 size-4"
      />
    </span>
  )
}

export function FilterForm({ locale, taxonomy, state, idPrefix }: FilterFormProps) {
  const navigate = useNavigate()
  const roots = topLevelCategories(taxonomy)
  const cities = rootCities(taxonomy)
  const childrenByParent = new Map<number, typeof taxonomy.categories>()
  for (const category of taxonomy.categories) {
    if (category.parentId == null) continue
    const siblings = childrenByParent.get(category.parentId) ?? []
    siblings.push(category)
    childrenByParent.set(category.parentId, siblings)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const raw: SearchUrlState = {}
    if (state.sort === 'price_asc') raw.sort = 'price_asc'
    const qEntry = form.get('q')
    const q = typeof qEntry === 'string' ? qEntry.trim() : ''
    if (q) raw.q = q
    const cat = Number(form.get('cat') ?? '')
    const city = Number(form.get('city') ?? '')
    const priceFrom = Number(form.get('priceFrom') ?? '')
    const priceTo = Number(form.get('priceTo') ?? '')
    if (Number.isInteger(cat) && cat > 0) raw.cat = cat
    if (Number.isInteger(city) && city > 0) raw.city = city
    if (Number.isFinite(priceFrom) && priceFrom > 0) raw.priceFrom = priceFrom
    if (Number.isFinite(priceTo) && priceTo > 0) raw.priceTo = priceTo
    const effective = cleanSearchState(applySmartQuery(raw, taxonomy))
    void navigate({ to: '/$locale/search', params: { locale }, search: effective })
  }

  return (
    <form
      action={`/${locale}/search`}
      method="get"
      onSubmit={handleSubmit}
      className="flex flex-col gap-5"
    >
      {state.sort === 'price_asc' && <input type="hidden" name="sort" value="price_asc" />}

      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-q`} className="text-ink text-sm font-bold">
          {t(locale, 'search.query')}
        </label>
        <input
          id={`${idPrefix}-q`}
          name="q"
          type="search"
          defaultValue={state.q ?? ''}
          placeholder={t(locale, 'search.queryPlaceholder')}
          autoComplete="off"
          className="border-line bg-surface text-ink placeholder:text-muted/70 focus:border-cobalt h-12 w-full rounded-xl border px-3.5 text-base font-medium transition-colors outline-none"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-cat`} className="text-ink text-sm font-bold">
          {t(locale, 'search.category')}
        </label>
        <SelectShell>
          <select
            id={`${idPrefix}-cat`}
            name="cat"
            defaultValue={state.cat ? String(state.cat) : ''}
            className="border-line bg-surface text-ink focus:border-cobalt h-12 w-full appearance-none rounded-xl border pr-9 pl-3.5 text-sm font-semibold transition-colors outline-none"
          >
            <option value="">{t(locale, 'search.allCategories')}</option>
            {roots.map((root) => {
              const children = childrenByParent.get(root.id) ?? []
              if (children.length === 0) {
                return (
                  <option key={root.id} value={String(root.id)}>
                    {categoryOptionLabel(locale, root)}
                  </option>
                )
              }
              return (
                <optgroup key={root.id} label={categoryOptionLabel(locale, root)}>
                  <option value={String(root.id)}>
                    {categoryOptionLabel(locale, root)} — {locale === 'mk' ? 'сите' : 'all'}
                  </option>
                  {children.map((child) => (
                    <option key={child.id} value={String(child.id)}>
                      {child.title}
                    </option>
                  ))}
                </optgroup>
              )
            })}
          </select>
        </SelectShell>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-city`} className="text-ink text-sm font-bold">
          {t(locale, 'search.city')}
        </label>
        <SelectShell>
          <select
            id={`${idPrefix}-city`}
            name="city"
            defaultValue={state.city ? String(state.city) : ''}
            className="border-line bg-surface text-ink focus:border-cobalt h-12 w-full appearance-none rounded-xl border pr-9 pl-3.5 text-sm font-semibold transition-colors outline-none"
          >
            <option value="">{t(locale, 'search.allCities')}</option>
            {cities.map((city) => (
              <option key={city.id} value={String(city.id)}>
                {city.name}
              </option>
            ))}
          </select>
        </SelectShell>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-ink mb-2 text-sm font-bold">
          {locale === 'mk' ? 'Цена (€)' : 'Price (€)'}
        </legend>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-xs font-semibold">
              {t(locale, 'search.priceFrom')}
            </span>
            <input
              name="priceFrom"
              type="number"
              inputMode="numeric"
              min={0}
              step={50}
              defaultValue={state.priceFrom ?? ''}
              placeholder="0"
              className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-12 w-full rounded-xl border px-3.5 text-base font-semibold tabular-nums transition-colors outline-none"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-muted text-xs font-semibold">{t(locale, 'search.priceTo')}</span>
            <input
              name="priceTo"
              type="number"
              inputMode="numeric"
              min={0}
              step={50}
              defaultValue={state.priceTo ?? ''}
              placeholder="∞"
              className="border-line bg-surface text-ink placeholder:text-muted/60 focus:border-cobalt h-12 w-full rounded-xl border px-3.5 text-base font-semibold tabular-nums transition-colors outline-none"
            />
          </label>
        </div>
      </fieldset>

      <div className="flex flex-col gap-2.5 pt-1">
        <button
          type="submit"
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {t(locale, 'search.apply')}
        </button>
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="text-muted hover:bg-canvas hover:text-ink inline-flex h-10 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors"
        >
          <RotateCcw aria-hidden="true" className="size-4" />
          {t(locale, 'search.reset')}
        </Link>
      </div>
    </form>
  )
}
