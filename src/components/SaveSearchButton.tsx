import { useQueryClient } from '@tanstack/react-query'
import { BookmarkCheck, BookmarkPlus } from 'lucide-react'
import { useState } from 'react'

import { useAccountSession } from '#/features/account/use-account'
import {
  accountKeys,
  addSavedSearchRequest,
  fetchSavedSearchesRequest,
  removeSavedSearchRequest,
} from '#/lib/account-client'
import { canonicalSavedSearchQuery, findRemoteSavedSearchId } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { removeSavedSearch, saveSearch } from '#/lib/local-store'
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
  const session = useAccountSession()
  const queryClient = useQueryClient()
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const mk = locale === 'mk'
  const authenticated = Boolean(session.data?.authenticated)
  const key = savedSearchKey(search)
  const existing = store.hydrated
    ? Object.values(store.savedSearches).find((item) => buildSearchQueryString(item.search) === key)
    : undefined
  const saved = Boolean(existing)
  const text = saved ? (mk ? 'Зачувано' : 'Saved') : mk ? 'Зачувај пребарување' : 'Save search'

  async function handleClick() {
    if (!store.hydrated || pending) return
    if (existing) {
      removeSavedSearch(existing.id)
      setMessage(mk ? 'Пребарувањето е отстрането од зачувани.' : 'Search removed from saved.')
      if (!authenticated) return
      setPending(true)
      try {
        const remote = await fetchSavedSearchesRequest()
        const remoteId = findRemoteSavedSearchId(existing, remote.items)
        if (remoteId != null) await removeSavedSearchRequest(remoteId)
        void queryClient.invalidateQueries({ queryKey: accountKeys.savedSearches, exact: true })
      } catch {
        saveSearch(existing.label, existing.search)
        setMessage(
          mk
            ? 'Не може да се синхронизира со сметката. Пребарувањето е вратено.'
            : 'Could not sync with your account. Search restored.',
        )
      } finally {
        setPending(false)
      }
      return
    }
    const queryString = canonicalSavedSearchQuery(search)
    const savedEntry = saveSearch(label, search)
    setMessage(mk ? 'Пребарувањето е зачувано.' : 'Search saved.')
    if (!authenticated) return
    setPending(true)
    try {
      const result = await addSavedSearchRequest(queryString)
      queryClient.setQueryData(accountKeys.savedSearches, result)
    } catch {
      removeSavedSearch(savedEntry.id)
      setMessage(
        mk
          ? 'Не може да се синхронизира со сметката. Пробај повторно.'
          : 'Could not sync with your account. Try again.',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      <button
        type="button"
        aria-pressed={saved}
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
          'inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
          saved
            ? 'border-ink bg-butter text-ink shadow-tag'
            : 'border-line bg-surface text-ink hover:border-ink hover:bg-butter/40',
        )}
      >
        {saved ? (
          <BookmarkCheck aria-hidden="true" className="size-4 shrink-0" />
        ) : (
          <BookmarkPlus aria-hidden="true" className="size-4 shrink-0" />
        )}
        {text}
      </button>
      <output aria-live="polite" className="sr-only">
        {message}
      </output>
    </div>
  )
}
