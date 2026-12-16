import { Link } from '@tanstack/react-router'
import { ArrowRight, Bookmark, Search } from 'lucide-react'

import { SavedSearchAlertControl } from '#/features/account/AlertControls'
import { useAccountSession } from '#/features/account/use-account'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import type { Locale } from '#/lib/domain'
import { useLocalStore } from '#/lib/use-local-store'

/**
 * Saved searches surfaced directly above search results: one tap reopens the
 * search and, when signed in, the bell toggles new-match alerts in place.
 */
export function SavedSearchStrip({ locale }: { locale: Locale }) {
  const store = useLocalStore()
  const session = useAccountSession()
  const mk = locale === 'mk'
  const authenticated = Boolean(session.data?.authenticated)

  if (!store.hydrated) return null
  const items = Object.values(store.savedSearches).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
  if (items.length === 0) return null

  return (
    <nav
      aria-label={mk ? 'Зачувани пребарувања' : 'Saved searches'}
      className="border-line/80 bg-surface/85 shadow-card mb-4 rounded-[20px] border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.12em] uppercase">
          <Bookmark aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
          {mk ? 'Зачувани пребарувања' : 'Saved searches'}
          <span className="border-line bg-canvas text-ink/75 grid h-5 min-w-5 place-items-center rounded-full border px-1 text-[10px] font-extrabold tabular-nums">
            {items.length}
          </span>
        </p>
        <Link
          to="/$locale/saved"
          params={{ locale }}
          search={{ tab: 'searches' }}
          className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1 text-[11px] font-bold underline-offset-2 hover:underline focus-visible:outline-offset-2"
        >
          {mk ? 'Сите зачувани' : 'All saved'}
          <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
        </Link>
      </div>
      <ul className="mt-2.5 flex list-none flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        {items.map((saved) => (
          <li
            key={saved.id}
            className="border-line bg-canvas/70 inline-flex shrink-0 items-center rounded-full border p-0.5"
          >
            <Link
              to="/$locale/search"
              params={{ locale }}
              search={saved.search}
              className="text-ink hover:text-cobalt inline-flex h-11 max-w-[16rem] min-w-0 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors focus-visible:outline-offset-2"
            >
              <Search aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{saved.label}</span>
            </Link>
            {authenticated && (
              <SavedSearchAlertControl
                queryString={canonicalSavedSearchQuery(saved.search)}
                label={saved.label}
                locale={locale}
                iconOnly
              />
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
