import { BookmarkCheck, BookmarkPlus } from 'lucide-react'
import { useRef, useState } from 'react'

import { AlertPopover } from '#/components/AlertPopover'
import { SavedSearchAlertControl } from '#/features/account/AlertControls'
import { SearchSaveAlertOffer } from '#/features/account/AlertOffers'
import { useSavedItemActions } from '#/features/account/saved-actions'
import { canonicalSavedSearchQuery } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import {
  buildSearchQueryString,
  hasActiveFilters,
  parseSearchUrl,
  type SearchUrlState,
} from '#/lib/search-params'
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
  const queryString = canonicalSavedSearchQuery(search)
  if (!hasActiveFilters(search) || queryString.length === 0) return null
  return (
    <SaveSearchButtonInner
      search={search}
      queryString={queryString}
      label={label}
      locale={locale}
      className={className}
    />
  )
}

function SaveSearchButtonInner({
  search,
  queryString,
  label,
  locale,
  className,
}: {
  search: SearchUrlState
  queryString: string
  label: string
  locale: Locale
  className?: string
}) {
  const store = useLocalStore()
  const actions = useSavedItemActions(locale)
  const anchorRef = useRef<HTMLDivElement | null>(null)
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'success' | 'error'>('success')
  const [pending, setPending] = useState(false)
  const [offerOpen, setOfferOpen] = useState(false)
  const mk = locale === 'mk'
  const key = savedSearchKey(search)
  const existing = store.hydrated
    ? Object.values(store.savedSearches).find((item) => buildSearchQueryString(item.search) === key)
    : undefined
  const saved = Boolean(existing)
  const text = saved ? (mk ? 'Зачувано' : 'Saved') : mk ? 'Зачувај пребарување' : 'Save search'

  function showMessage(next: string, tone: 'success' | 'error' = 'success') {
    setMessage(next)
    setMessageTone(tone)
  }

  async function handleClick() {
    if (!store.hydrated || pending) return
    setOfferOpen(false)
    setMessage('')
    if (existing) {
      if (!actions.authenticated) {
        showMessage(mk ? 'Пребарувањето е отстрането од зачувани.' : 'Search removed from saved.')
        void actions.removeSearch(existing)
        return
      }
      setPending(true)
      const result = await actions.removeSearch(existing)
      if (!result.ok) {
        showMessage(
          mk
            ? 'Не може да се синхронизира со сметката. Пребарувањето е вратено.'
            : 'Could not sync with your account. Search restored.',
          'error',
        )
      } else if (result.alertRemoved) {
        showMessage(
          mk
            ? 'Пребарувањето е отстрането од зачувани, а известувањето за нови резултати е исклучено.'
            : 'Search removed from saved and its new-match alert turned off.',
        )
      } else {
        showMessage(mk ? 'Пребарувањето е отстрането од зачувани.' : 'Search removed from saved.')
      }
      setPending(false)
      return
    }
    if (!actions.authenticated) {
      showMessage(mk ? 'Пребарувањето е зачувано.' : 'Search saved.')
      void actions.saveSearch(label, search)
      setOfferOpen(true)
      return
    }
    setPending(true)
    const result = await actions.saveSearch(label, search)
    if (!result.ok) {
      setOfferOpen(false)
      showMessage(
        mk
          ? 'Не може да се синхронизира со сметката. Пробај повторно.'
          : 'Could not sync with your account. Try again.',
        'error',
      )
    } else {
      showMessage(mk ? 'Пребарувањето е зачувано.' : 'Search saved.')
      setOfferOpen(true)
    }
    setPending(false)
  }

  return (
    <div className={cn('relative inline-flex flex-col items-start gap-1', className)}>
      <div ref={anchorRef} className="relative inline-flex items-center gap-1.5">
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
            'inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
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
          <SavedSearchAlertControl
            queryString={queryString}
            label={label}
            locale={locale}
            iconOnly
          />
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
              onNotice={showMessage}
            />
          </AlertPopover>
        )}
      </div>
      {message && messageTone === 'error' && (
        <p
          role="alert"
          className="text-danger bg-peachblock/55 border-danger/35 max-w-full rounded-xl border px-2.5 py-1 text-[11px] leading-snug font-bold"
        >
          {message}
        </p>
      )}
      <output aria-live="polite" className="sr-only">
        {messageTone === 'success' ? message : ''}
      </output>
    </div>
  )
}
