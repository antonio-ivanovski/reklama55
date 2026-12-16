import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Banknote, Clock, HandCoins, History, Search, Trash2 } from 'lucide-react'

import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { clearRecentSearches, clearRecentlyViewed } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

const MAX_VISIBLE = 6

export function RecentActivity({ locale }: { locale: Locale }) {
  const store = useLocalStore()
  const displayCurrency = useDisplayCurrency()
  const mk = locale === 'mk'

  if (!store.hydrated) return null
  const searches = store.recentSearches.slice(0, MAX_VISIBLE)
  const viewed = store.recentlyViewed.slice(0, MAX_VISIBLE)
  if (searches.length === 0 && viewed.length === 0) return null

  return (
    <section
      aria-labelledby="recent-activity-title"
      className="mx-auto mt-16 w-full max-w-[1320px] px-4 sm:mt-20 sm:px-6 lg:px-8"
    >
      <div>
        <p className="text-cobalt inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase">
          <History aria-hidden="true" className="size-3.5 shrink-0" />
          {mk ? 'Само на уредов' : 'On this device only'}
        </p>
        <h2
          id="recent-activity-title"
          className="font-display mt-2 text-[clamp(1.55rem,2.8vw,2.35rem)] leading-tight font-extrabold tracking-[-0.04em]"
        >
          {mk ? 'Продолжи каде што застана' : 'Pick up where you left off'}
        </h2>
      </div>

      <div className="mt-6 flex flex-col gap-8">
        {searches.length > 0 && (
          <div aria-labelledby="recent-searches-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="recent-searches-title"
                className="inline-flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]"
              >
                <Search aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {mk ? 'Последни пребарувања' : 'Recent searches'}
              </h3>
              <button
                type="button"
                onClick={clearRecentSearches}
                aria-label={mk ? 'Исчисти последни пребарувања' : 'Clear recent searches'}
                className="text-muted hover:text-ink hover:bg-canvas inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition-colors focus-visible:outline-offset-2"
              >
                <Trash2 aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Исчисти' : 'Clear'}
              </button>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2">
              {searches.map((entry) => (
                <li key={entry.id} className="max-w-full min-w-0">
                  <Link
                    to="/$locale/search"
                    params={{ locale }}
                    search={entry.search}
                    className="border-line bg-surface text-ink hover:border-ink hover:bg-butter/40 group inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-offset-2"
                  >
                    <Search aria-hidden="true" className="text-muted size-3.5 shrink-0" />
                    <span className="truncate">{entry.label}</span>
                    <ArrowUpRight
                      aria-hidden="true"
                      className="text-muted group-hover:text-ink size-3.5 shrink-0 transition-colors"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {viewed.length > 0 && (
          <div aria-labelledby="recently-viewed-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="recently-viewed-title"
                className="inline-flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]"
              >
                <Clock aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {mk ? 'Неодамна видени' : 'Recently viewed'}
              </h3>
              <button
                type="button"
                onClick={clearRecentlyViewed}
                aria-label={mk ? 'Исчисти неодамна видени' : 'Clear recently viewed'}
                className="text-muted hover:text-ink hover:bg-canvas inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition-colors focus-visible:outline-offset-2"
              >
                <Trash2 aria-hidden="true" className="size-3.5 shrink-0" />
                {mk ? 'Исчисти' : 'Clear'}
              </button>
            </div>
            <ul className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
              {viewed.map(({ ad }) => {
                const PriceIcon = ad.price.kind === 'negotiable' ? HandCoins : Banknote
                return (
                  <li key={ad.id} className="w-44 shrink-0 snap-start sm:w-48">
                    <Link
                      to="/$locale/ad/$adId"
                      params={{ locale, adId: String(ad.id) }}
                      className="rounded-card border-ink/10 bg-surface shadow-card hover:shadow-lift group flex h-full flex-col overflow-hidden border transition-shadow focus-visible:outline-offset-2"
                    >
                      <span className="border-line/70 bg-line relative block aspect-[4/3] overflow-hidden border-b">
                        {ad.imageUrl ? (
                          <img
                            src={ad.imageUrl}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                          />
                        ) : (
                          <span className="pattern-grid bg-mintblock/50 block size-full" />
                        )}
                      </span>
                      <span className="flex flex-1 flex-col gap-1.5 p-3">
                        <span className="text-ink line-clamp-2 text-[13px] leading-snug font-bold">
                          {ad.title}
                        </span>
                        <span className="text-muted mt-auto inline-flex items-center gap-1 text-xs font-extrabold tabular-nums">
                          <PriceIcon aria-hidden="true" className="size-3.5 shrink-0" />
                          {formatPriceInCurrency(ad.price, locale, displayCurrency)}
                        </span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
