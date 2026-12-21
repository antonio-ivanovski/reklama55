import { Link } from '@tanstack/react-router'
import { ArrowRight, GitCompareArrows, Images, X } from 'lucide-react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { adPrimaryImageSet } from '#/lib/images'
import { clearCompare, MAX_COMPARE } from '#/lib/local-store'
import { useCompareEntries, useLocalStoreHydrated } from '#/lib/use-local-store'

/**
 * Fixed bottom tray listing ads queued for comparison. Renders nothing until
 * the local store hydrates and at least one ad is queued.
 */
export function CompareTray({ locale, hidden = false }: { locale: Locale; hidden?: boolean }) {
  const hydrated = useLocalStoreHydrated()
  const compare = useCompareEntries()
  if (hidden || !hydrated || compare.length === 0) return null

  const mk = locale === 'mk'
  const count = compare.length
  const ids = compare.map((entry) => entry.id).join(',')

  return (
    <>
      <div
        aria-hidden="true"
        className="h-20 max-lg:[body:has([data-mobile-tabbar])_&]:h-[calc(8.5rem+env(safe-area-inset-bottom))]"
      />
      <div
        data-compare-tray
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 max-lg:[body:has([data-mobile-tabbar])_&]:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-lg:[body:has([data-mobile-tabbar])_&]:pb-2"
      >
        <section
          aria-label={mk ? 'Споредба на огласи' : 'Compare listings'}
          className="border-line bg-surface text-ink shadow-lift rounded-card pointer-events-auto mx-auto flex max-w-3xl items-center gap-2 border px-3 py-2.5 sm:gap-4 sm:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <span className="bg-canvas border-line text-ink hidden size-9 shrink-0 place-items-center rounded-full border sm:grid">
              <GitCompareArrows aria-hidden="true" className="size-4" />
            </span>
            <ul className="hidden shrink-0 items-center sm:flex" aria-hidden="true">
              {compare.map((entry, index) => (
                <li
                  key={entry.id}
                  className={cn(
                    'border-line bg-canvas relative size-8 overflow-hidden rounded-lg border',
                    index > 0 && '-ml-2',
                  )}
                >
                  <AdThumbnail
                    image={adPrimaryImageSet(entry.ad, 'medium')}
                    sizes="32px"
                    className="size-full"
                    fallback={
                      <span className="pattern-grid text-muted grid size-full place-items-center">
                        <Images className="size-3.5" />
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
            <p className="min-w-0 truncate text-sm font-bold">
              <span className="text-cobalt tabular-nums">
                {count} / {MAX_COMPARE}
              </span>{' '}
              <span className="text-muted hidden font-semibold sm:inline">
                {mk ? 'огласи за споредба' : 'ads to compare'}
              </span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                clearCompare()
              }}
              aria-label={mk ? 'Исчисти споредба' : 'Clear compare'}
              title={mk ? 'Исчисти' : 'Clear'}
              className="border-line text-muted hover:border-ink hover:text-ink inline-flex size-10 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
            <Link
              to="/$locale/compare"
              params={{ locale }}
              search={{ ids }}
              className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-extrabold whitespace-nowrap transition-colors"
            >
              <GitCompareArrows aria-hidden="true" className="size-4 shrink-0" />
              {mk ? 'Спореди' : 'Compare'} ({count})
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </Link>
          </div>
        </section>
      </div>
    </>
  )
}
