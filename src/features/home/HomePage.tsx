import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'

import { CompareTray } from '#/components/CompareTray'
import { ResultCard } from '#/features/search/ResultCard'
import { RowEnrichmentProvider } from '#/features/search/row-enrichment-provider'
import type { HomeData, Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'

import { HomeSearchSection } from './HomeSearchSection'
import { RecentActivity } from './RecentActivity'

interface HomePageProps {
  locale: Locale
  home: HomeData
  taxonomy: Taxonomy
}

export function HomePage({ locale, home, taxonomy }: HomePageProps) {
  const featured = home.featured.slice(0, 8)
  const latest = home.latest.slice(0, 8)

  return (
    <RowEnrichmentProvider>
      <div>
        <HomeSearchSection locale={locale} taxonomy={taxonomy} />

        <RecentActivity locale={locale} />

        {latest.length > 0 && (
          <section
            aria-labelledby="home-latest-title"
            className="mx-auto mt-4 w-full max-w-[1320px] px-4 sm:mt-8 sm:px-6 lg:px-8"
          >
            <div className="flex items-end justify-between gap-4">
              <h2
                id="home-latest-title"
                className="text-ink text-lg leading-tight font-extrabold tracking-[-0.02em] sm:text-xl"
              >
                {t(locale, 'home.latestTitle')}
              </h2>
              <Link
                to="/$locale/search"
                params={{ locale }}
                search={{}}
                className="text-ink hover:text-cobalt -my-2 inline-flex shrink-0 items-center gap-1.5 py-2 text-sm font-bold transition-colors"
              >
                {t(locale, 'home.seeAll')}
                <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
              </Link>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-x-5 gap-y-6 sm:mt-3 sm:grid-cols-2 lg:grid-cols-4">
              {latest.map((ad) => (
                <ResultCard key={ad.id} ad={ad} locale={locale} />
              ))}
            </div>
          </section>
        )}

        {featured.length > 0 && (
          <section
            aria-labelledby="home-promoted-title"
            className="mx-auto mt-8 w-full max-w-[1320px] px-4 sm:mt-10 sm:px-6 lg:px-8"
          >
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="home-promoted-title"
                  className="text-ink text-lg leading-tight font-extrabold tracking-[-0.02em] sm:text-xl"
                >
                  {t(locale, 'home.featuredTitle')}
                </h2>
                <span className="border-line bg-canvas text-ink rounded-full border px-2.5 py-1 text-[11px] font-bold">
                  {t(locale, 'ad.promoted')}
                </span>
              </div>
              <p className="text-muted max-w-md text-xs leading-relaxed">
                {t(locale, 'search.promotedNote')}
              </p>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map((ad, index) => (
                <ResultCard key={ad.id} ad={ad} locale={locale} priority={index < 2} />
              ))}
            </div>
          </section>
        )}

        <CompareTray locale={locale} />
      </div>
    </RowEnrichmentProvider>
  )
}
