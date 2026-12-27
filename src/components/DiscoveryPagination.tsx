import { ArrowLeft, ArrowRight } from 'lucide-react'

import {
  DISCOVERY_RESULTS_MAX_PAGE,
  discoveryBrowseState,
  discoveryNextPagePath,
  discoveryPreviousPagePath,
  discoveryResultsPath,
  isDiscoveryResultsPage,
  type DiscoveryResultsPage,
} from '#/lib/discovery-pagination'
import type { Locale } from '#/lib/domain'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'

export interface DiscoveryPaginationProps {
  locale: Locale
  state: SearchUrlState
  hasNext: boolean
  onLoadMore?: () => void
}

export interface DiscoveryResultsPaginationProps {
  locale: Locale
  state: SearchUrlState
  page: DiscoveryResultsPage
  hasNext: boolean
}

function paginationCopy(locale: Locale) {
  return locale === 'mk'
    ? {
        navLabel: 'Страници со резултати',
        previous: 'Претходна страница',
        next: 'Следна страница',
      }
    : {
        navLabel: 'Result pages',
        previous: 'Previous page',
        next: 'Next page',
      }
}

const LINK_CLASS =
  'border-line bg-surface text-ink hover:border-ink hover:bg-canvas focus-visible:outline-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2'

/** First-page SSR next link for clean discovery listings (page 2 only). */
export function DiscoveryPagination({
  locale,
  state,
  hasNext,
  onLoadMore,
}: DiscoveryPaginationProps) {
  const clean = discoveryBrowseState(state)
  if (!clean || !hasNext) return null
  const copy = paginationCopy(locale)
  const href = discoveryResultsPath(locale, 2, clean)
  if (onLoadMore) {
    return (
      <a
        href={href}
        rel="next"
        className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-extrabold transition-colors"
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return
          event.preventDefault()
          onLoadMore()
        }}
      >
        {t(locale, 'search.loadMore')}
      </a>
    )
  }
  return (
    <nav aria-label={copy.navLabel} className="flex items-center justify-center gap-2">
      <a href={href} rel="next" className={LINK_CLASS}>
        {copy.next}
        <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
      </a>
    </nav>
  )
}

/** Previous/next SSR pager for bounded continuation pages (2–4). */
export function DiscoveryResultsPagination({
  locale,
  state,
  page,
  hasNext,
}: DiscoveryResultsPaginationProps) {
  const clean = discoveryBrowseState(state)
  if (!clean || !isDiscoveryResultsPage(page)) return null
  const copy = paginationCopy(locale)
  const previousHref = discoveryPreviousPagePath(locale, page, clean)
  const nextHref = discoveryNextPagePath(locale, page, clean, hasNext)
  const pageLabel = locale === 'mk' ? `Страница ${page}` : `Page ${page}`
  return (
    <nav aria-label={copy.navLabel} className="flex flex-wrap items-center justify-center gap-2">
      <a href={previousHref} rel="prev" className={LINK_CLASS}>
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {copy.previous}
      </a>
      <span
        aria-current="page"
        className="text-muted inline-flex h-11 items-center px-1 text-xs font-extrabold tabular-nums"
      >
        {pageLabel}
      </span>
      {page < DISCOVERY_RESULTS_MAX_PAGE && nextHref ? (
        <a href={nextHref} rel="next" className={LINK_CLASS}>
          {copy.next}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </a>
      ) : null}
    </nav>
  )
}
