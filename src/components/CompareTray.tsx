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
      <div aria-hidden="true" className="h-20" />
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        <section
          aria-label={mk ? 'Споредба на огласи' : 'Compare listings'}
          className="border-ink bg-ink text-surface shadow-lift pointer-events-auto mx-auto flex max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border-2 px-3 py-2.5 sm:flex-nowrap sm:gap-x-4 sm:px-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="bg-butter text-ink hidden size-9 shrink-0 place-items-center rounded-full sm:grid">
              <GitCompareArrows aria-hidden="true" className="size-4" />
            </span>
            <ul className="flex shrink-0 items-center" aria-hidden="true">
              {compare.map((entry, index) => (
                <li
                  key={entry.id}
                  className={cn(
                    'border-surface bg-canvas relative size-9 overflow-hidden rounded-lg border-2',
                    index > 0 && '-ml-2',
                  )}
                >
                  <AdThumbnail
                    image={adPrimaryImageSet(entry.ad, 'medium')}
                    sizes="36px"
                    className="size-full"
                    fallback={
                      <span className="pattern-grid text-ink/70 grid size-full place-items-center">
                        <Images className="size-3.5" />
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
            <p className="min-w-0 truncate text-sm font-bold">
              <span className="text-butter tabular-nums">
                {count} / {MAX_COMPARE}
              </span>{' '}
              <span className="text-surface/75 font-semibold">
                {mk ? 'огласи за споредба' : 'ads to compare'}
              </span>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                clearCompare()
              }}
              aria-label={mk ? 'Исчисти споредба' : 'Clear compare'}
              title={mk ? 'Исчисти' : 'Clear'}
              className="border-surface/25 text-surface hover:bg-surface/10 inline-flex size-9 items-center justify-center rounded-full border transition-colors focus-visible:outline-offset-2"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
            <Link
              to="/$locale/compare"
              params={{ locale }}
              search={{ ids }}
              className="bg-butter text-ink hover:bg-surface inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-extrabold whitespace-nowrap transition-colors"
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
