import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { AllCategoriesGrid } from '#/components/AllCategoriesGrid'
import { SearchStrip } from '#/components/SearchStrip'
import type { Locale, Taxonomy } from '#/lib/domain'

/**
 * Compact search-first home block: heading, assistant entry and the search
 * strip share the query state so the assistant hand-off keeps the typed text
 * while category shortcuts stay compact next to the search.
 */
export function HomeSearchSection({ locale, taxonomy }: { locale: Locale; taxonomy: Taxonomy }) {
  const [query, setQuery] = useState('')
  const mk = locale === 'mk'
  const assistantHref = `/${locale}/agent${
    query.trim() ? `?q=${encodeURIComponent(query.trim().slice(0, 80))}` : ''
  }`

  return (
    <section
      aria-labelledby="home-search-title"
      className="mx-auto w-full max-w-[1320px] px-4 pt-2 sm:px-6 sm:pt-5 lg:px-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h1
          id="home-search-title"
          className="text-ink text-base leading-tight font-extrabold tracking-[-0.02em] text-balance sm:text-xl"
        >
          {mk ? 'Што бараш?' : 'What are you looking for?'}
        </h1>
        <a
          href={assistantHref}
          className="text-muted hover:text-ink focus-visible:outline-ink inline-flex min-h-11 items-center gap-1.5 rounded-full text-[11px] font-semibold transition-colors sm:text-xs md:min-h-8"
        >
          <Sparkles aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
          {mk ? 'Прашај го асистентот' : 'Ask the assistant'}
        </a>
      </div>
      <div className="mt-1.5 sm:mt-2.5">
        <SearchStrip locale={locale} taxonomy={taxonomy} query={query} onQueryChange={setQuery} />
      </div>
      <div className="mt-2 sm:mt-3">
        <AllCategoriesGrid locale={locale} taxonomy={taxonomy} />
      </div>
    </section>
  )
}
