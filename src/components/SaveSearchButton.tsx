import { BookmarkCheck, BookmarkPlus } from 'lucide-react'
import { useRef, useState } from 'react'

import { AlertPopover } from '#/components/AlertPopover'
import { SavedSearchAlertControl } from '#/features/account/AlertControls'
import { SearchSaveAlertOffer } from '#/features/account/AlertOffers'
import { useSavedItemActions } from '#/features/account/saved-actions'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { buildSearchQueryString, parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { useLocalStore } from '#/lib/use-local-store'

/** Canonical key matching how the local store dedupes saved searches. */
export function savedSearchKey(search: SearchUrlState): string {
  return buildSearchQueryString(parseSearchUrl({ ...search, page: undefined, view: undefined }))
}

export function SaveSearchButton({
  search,
  label,
  locale,
  className,
}: {
  search: SearchUrlState
  label: string
  locale: Locale
  className?: string
}) {
  const store = useLocalStore()
  const actions = useSavedItemActions(locale)
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [offerOpen, setOfferOpen] = useState(false)
  const mk = locale === 'mk'
  const key = savedSearchKey(search)
  const existing = store.hydrated
    ? Object.values(store.savedSearches).find((item) => buildSearchQueryString(item.search) === key)
    : undefined
  const saved = Boolean(existing)
  const text = saved ? (mk ? 'Зачувано' : 'Saved') : mk ? 'Зачувај пребарување' : 'Save search'
  const queryString = canonicalSavedSearchQuery(search)

  async function handleClick() {
    if (!store.hydrated || pending) return
    setOfferOpen(false)
    if (existing) {
      setMessage(mk ? 'Пребарувањето е отстрането од зачувани.' : 'Search removed from saved.')
      if (!actions.authenticated) {
        void actions.removeSearch(existing)
        return
      }
      setPending(true)
      const result = await actions.removeSearch(existing)
      if (!result.ok) {
        setMessage(
          mk
            ? 'Не може да се синхронизира со сметката. Пребарувањето е вратено.'
            : 'Could not sync with your account. Search restored.',
        )
      } else if (result.alertRemoved) {
        setMessage(
          mk
            ? 'Пребарувањето е отстрането од зачувани, а известувањето за нови резултати е исклучено.'
            : 'Search removed from saved and its new-match alert turned off.',
        )
      }
      setPending(false)
      return
    }
    setMessage(mk ? 'Пребарувањето е зачувано.' : 'Search saved.')
    if (!actions.authenticated) {
      void actions.saveSearch(label, search)
      setOfferOpen(true)
      return
    }
    setPending(true)
    const result = await actions.saveSearch(label, search)
    if (!result.ok) {
      setOfferOpen(false)
      setMessage(
        mk
          ? 'Не може да се синхронизира со сметката. Пробај повторно.'
          : 'Could not sync with your account. Try again.',
      )
    } else {
      setOfferOpen(true)
    }
    setPending(false)
  }

  return (
    <div ref={anchorRef} className={cn('relative inline-flex items-center gap-1.5', className)}>
      <button
        type="button"
        aria-pressed={saved}
        aria-haspopup="dialog"
        aria-expanded={offerOpen}
        disabled={!store.hydrated || pending}
        title={
          mk
            ? saved
              ? 'Отстрани го зачуваното пребарување'
              : 'Зачувај го ова пребарување'
            : saved
              ? 'Remove saved search'
              : 'Save this search'
        }
        onClick={() => {
          void handleClick()
        }}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          saved
            ? 'border-ink bg-butter text-ink'
            : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
        )}
      >
        {saved ? (
          <BookmarkCheck aria-hidden="true" className="size-4 shrink-0" />
        ) : (
          <BookmarkPlus aria-hidden="true" className="size-4 shrink-0" />
        )}
        {text}
      </button>
      {actions.authenticated && (
        <SavedSearchAlertControl queryString={queryString} label={label} locale={locale} iconOnly />
      )}
      {offerOpen && (
        <AlertPopover
          anchorRef={anchorRef}
          onClose={() => {
            setOfferOpen(false)
          }}
          title={mk ? 'Известување за нови резултати' : 'New-match alerts'}
          locale={locale}
        >
          <SearchSaveAlertOffer
            queryString={queryString}
            label={label}
            locale={locale}
            onClose={() => {
              setOfferOpen(false)
            }}
            onNotice={setMessage}
          />
        </AlertPopover>
      )}
      <output aria-live="polite" className="sr-only">
        {message}
      </output>
    </div>
  )
}
