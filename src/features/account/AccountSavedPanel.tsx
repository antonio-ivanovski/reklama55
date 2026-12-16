import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, BookmarkCheck, BookmarkX, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { AdThumbnail } from '#/components/gallery/AdThumbnail'
import { accountErrorMessage } from '#/lib/account'
import {
  accountKeys,
  fetchSavedSearchesRequest,
  removeFavoriteRequest,
  removeSavedSearchRequest,
} from '#/lib/account-client'
import { canonicalSavedSearchQuery, findRemoteSavedSearchId } from '#/lib/account-sync'
import { cn } from '#/lib/cn'
import type { Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import { adPrimaryImageSet } from '#/lib/images'
import { addSavedAd, removeSavedAd, removeSavedSearch, saveSearch } from '#/lib/local-store'
import { useLocalStore } from '#/lib/use-local-store'

import { useAccountSync } from './AccountSyncProvider'
import {
  FormBanner,
  accountDangerButtonClass,
  accountPrimaryButtonClass,
  accountSecondaryButtonClass,
} from './AccountUi'
import { SavedSearchAlertControl } from './AlertControls'

export function AccountSavedPanel({ locale }: { locale: Locale }) {
  const mk = locale === 'mk'
  const store = useLocalStore()
  const queryClient = useQueryClient()
  const sync = useAccountSync()
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const savedAds = Object.values(store.savedAds).toSorted((a, b) =>
    b.savedAt.localeCompare(a.savedAt),
  )
  const savedSearches = Object.values(store.savedSearches).toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )

  async function handleRemoveAd(adId: number) {
    const entry = store.savedAds[String(adId)]
    if (!entry || pendingKey) return
    setActionError('')
    setNotice('')
    setPendingKey(`ad:${adId}`)
    removeSavedAd(adId)
    try {
      await removeFavoriteRequest(adId)
      void queryClient.invalidateQueries({ queryKey: accountKeys.favorites, exact: true })
      setNotice(mk ? 'Огласот е отстранет од зачувани.' : 'Listing removed from saved.')
    } catch {
      addSavedAd(entry.ad, entry.note)
      setActionError(accountErrorMessage('FAVORITE_FAILED', locale))
    } finally {
      setPendingKey(null)
    }
  }

  async function handleRemoveSearch(savedId: string) {
    const entry = store.savedSearches[savedId]
    if (!entry || pendingKey) return
    setActionError('')
    setNotice('')
    setPendingKey(`search:${savedId}`)
    removeSavedSearch(savedId)
    try {
      const remote = await fetchSavedSearchesRequest()
      const remoteId = findRemoteSavedSearchId(entry, remote.items)
      if (remoteId != null) await removeSavedSearchRequest(remoteId)
      void queryClient.invalidateQueries({ queryKey: accountKeys.savedSearches, exact: true })
      setNotice(mk ? 'Пребарувањето е отстрането.' : 'Saved search removed.')
    } catch {
      saveSearch(entry.label, entry.search)
      setActionError(accountErrorMessage('SAVED_SEARCH_FAILED', locale))
    } finally {
      setPendingKey(null)
    }
  }

  async function handleSync() {
    setActionError('')
    setNotice('')
    await sync.syncNow()
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold tracking-[-0.03em] sm:text-2xl">
            {mk ? 'Зачувано со сметката' : 'Saved with your account'}
          </h2>
          <p className="text-muted mt-0.5 max-w-[60ch] text-xs leading-relaxed font-semibold">
            {mk
              ? 'Зачуваните огласи и пребарувања се спојуваат со твојата Reklama5 сметка и остануваат достапни и на уредов.'
              : 'Saved listings and searches merge with your Reklama5 account and stay available on this device too.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void handleSync()
            }}
            disabled={sync.syncing}
            className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-3.5', sync.syncing && 'animate-spin')}
            />
            {sync.syncing
              ? mk
                ? 'Се синхронизира…'
                : 'Syncing…'
              : mk
                ? 'Синхронизирај сега'
                : 'Sync now'}
          </button>
          <Link
            to="/$locale/saved"
            params={{ locale }}
            className={cn(accountSecondaryButtonClass, 'h-10 px-4 text-xs')}
          >
            {mk ? 'Сите зачувани' : 'All saved'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>

      {sync.status === 'synced' && (
        <FormBanner tone="success">
          {mk ? 'Синхронизирано со твојата сметка.' : 'Synced with your account.'}
        </FormBanner>
      )}
      {notice && <FormBanner tone="success">{notice}</FormBanner>}
      {actionError && <FormBanner tone="error">{actionError}</FormBanner>}

      <section className="flex flex-col gap-3">
        <h3 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
          <BookmarkCheck aria-hidden="true" className="text-cobalt size-4" />
          {mk ? 'Зачувани огласи' : 'Saved listings'} ({savedAds.length})
        </h3>
        {savedAds.length === 0 ? (
          <div className="border-ink/20 bg-canvas/50 flex flex-col items-start gap-3 rounded-[20px] border border-dashed p-5">
            <p className="text-muted text-sm leading-relaxed font-semibold">
              {mk
                ? 'Сè уште нема зачувани огласи. Притисни bookmark на оглас за да го чуваш овде и на сметката.'
                : 'No saved listings yet. Press the bookmark on any ad to keep it here and on your account.'}
            </p>
            <Link
              to="/$locale/search"
              params={{ locale }}
              className={cn(accountPrimaryButtonClass, 'h-10 px-4 text-xs')}
            >
              <Search aria-hidden="true" className="size-4" />
              {mk ? 'Пребарај огласи' : 'Browse listings'}
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {savedAds.map(({ ad }) => (
              <li
                key={ad.id}
                className="border-ink/10 bg-surface shadow-card flex items-start gap-3 rounded-[20px] border p-3"
              >
                <Link
                  to="/$locale/ad/$adId"
                  params={{ locale, adId: String(ad.id) }}
                  className="border-line bg-canvas block size-16 shrink-0 overflow-hidden rounded-xl border"
                >
                  <AdThumbnail image={adPrimaryImageSet(ad, 'medium')} className="size-full" />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    to="/$locale/ad/$adId"
                    params={{ locale, adId: String(ad.id) }}
                    className="text-ink hover:text-cobalt line-clamp-2 text-sm leading-snug font-extrabold tracking-[-0.01em]"
                  >
                    {ad.title}
                  </Link>
                  <p className="text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-semibold">
                    <span className="text-ink font-extrabold tabular-nums">
                      {formatPrice(ad.price, locale)}
                    </span>
                    {ad.cityName && <span>{ad.cityName}</span>}
                    {ad.categoryName && <span>{ad.categoryName}</span>}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleRemoveAd(ad.id)
                  }}
                  disabled={pendingKey !== null}
                  aria-label={mk ? `Отстрани: ${ad.title}` : `Remove: ${ad.title}`}
                  title={mk ? 'Отстрани од зачувани' : 'Remove from saved'}
                  className={cn(accountDangerButtonClass, 'size-9 shrink-0 px-0')}
                >
                  <BookmarkX aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="flex items-center gap-2 text-sm font-extrabold tracking-[-0.01em]">
          <Search aria-hidden="true" className="text-cobalt size-4" />
          {mk ? 'Зачувани пребарувања' : 'Saved searches'} ({savedSearches.length})
        </h3>
        {savedSearches.length === 0 ? (
          <p className="border-ink/20 bg-canvas/50 text-muted rounded-[20px] border border-dashed p-5 text-sm leading-relaxed font-semibold">
            {mk
              ? 'Нема зачувани пребарувања. Зачувај пребарување од резултатите за да го најдеш подоцна и на друг уред.'
              : 'No saved searches yet. Save a search from the results to find it later on any device.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {savedSearches.map((saved) => (
              <li
                key={saved.id}
                className="border-ink/10 bg-surface flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5"
              >
                <span className="min-w-0 flex-1 truncate text-sm font-bold">{saved.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <SavedSearchAlertControl
                    queryString={canonicalSavedSearchQuery(saved.search)}
                    label={saved.label}
                    locale={locale}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void handleRemoveSearch(saved.id)
                    }}
                    disabled={pendingKey !== null}
                    aria-label={mk ? `Избриши: ${saved.label}` : `Delete: ${saved.label}`}
                    title={mk ? 'Избриши зачувано пребарување' : 'Delete saved search'}
                    className={cn(accountDangerButtonClass, 'size-9 shrink-0 px-0')}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
