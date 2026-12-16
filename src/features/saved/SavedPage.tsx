import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookmarkCheck,
  Cloud,
  FolderHeart,
  GitCompareArrows,
  HardDrive,
  RefreshCw,
  Search,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { CompareTray } from '#/components/CompareTray'
import {
  getSavedSyncStatusSnapshot,
  getServerSavedSyncStatusSnapshot,
  subscribeSavedSyncStatus,
  syncSavedItems,
  type SavedSyncStatusKind,
} from '#/features/account/sync'
import { useAccountSession } from '#/features/account/use-account'
import { SavedAgentTools } from '#/features/agent/SavedAgentTools'
import { cn } from '#/lib/cn'
import type { Locale, Taxonomy } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { useLocalStore } from '#/lib/use-local-store'

import { SavedAdsTab } from './SavedAdsTab'
import { SavedCollectionsTab } from './SavedCollectionsTab'
import { SavedSearchesTab } from './SavedSearchesTab'
import { SavedToolbar } from './SavedToolbar'

export type SavedTab = 'ads' | 'searches' | 'collections'

interface TabItem {
  id: SavedTab
  label: string
  icon: LucideIcon
  count: number
}

function SavedSkeleton({ locale }: { locale: Locale }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <output aria-live="polite" className="sr-only">
        {locale === 'mk' ? 'Се вчитува зачуваното…' : 'Loading saved items…'}
      </output>
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          aria-hidden="true"
          className="rounded-card border-ink/10 bg-surface shadow-card flex flex-col gap-4 border p-4 sm:flex-row sm:p-5"
        >
          <span className="bg-line/80 block aspect-[4/3] w-full shrink-0 animate-pulse rounded-xl sm:w-44" />
          <div className="flex flex-1 flex-col gap-2.5">
            <span className="bg-line/80 block h-4 w-3/5 animate-pulse rounded-full" />
            <span className="bg-line/80 block h-3 w-2/5 animate-pulse rounded-full" />
            <span className="bg-line/80 block h-3 w-4/5 animate-pulse rounded-full" />
            <span className="bg-line/80 mt-2 block h-16 w-full animate-pulse rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function SavedPage({
  locale,
  taxonomy,
  tab,
}: {
  locale: Locale
  taxonomy: Taxonomy
  tab: SavedTab
}) {
  const store = useLocalStore()
  const session = useAccountSession()
  const authenticated = Boolean(session.data?.authenticated)
  const rawUserId = session.data?.authenticated ? session.data.user?.id : null
  const activeUserId =
    typeof rawUserId === 'number' && Number.isSafeInteger(rawUserId) && rawUserId > 0
      ? rawUserId
      : null
  const syncSnapshot = useSyncExternalStore(
    subscribeSavedSyncStatus,
    getSavedSyncStatusSnapshot,
    getServerSavedSyncStatusSnapshot,
  )
  const syncStatus: SavedSyncStatusKind =
    authenticated && activeUserId !== null && syncSnapshot.userId === activeUserId
      ? syncSnapshot.status
      : 'idle'
  const mk = locale === 'mk'
  const statusText = !authenticated
    ? mk
      ? 'Само на уредов'
      : 'On this device only'
    : syncStatus === 'synced'
      ? t(locale, 'saved.sync.synced')
      : syncStatus === 'syncing'
        ? t(locale, 'saved.sync.syncing')
        : syncStatus === 'error'
          ? t(locale, 'saved.sync.error')
          : t(locale, 'saved.sync.idle')
  const StatusIcon = !authenticated
    ? HardDrive
    : syncStatus === 'error'
      ? TriangleAlert
      : syncStatus === 'syncing'
        ? RefreshCw
        : Cloud
  const canRetrySync =
    authenticated && activeUserId !== null && (syncStatus === 'error' || syncStatus === 'idle')
  const syncFailed = authenticated && syncStatus === 'error'
  const counts = {
    ads: Object.keys(store.savedAds).length,
    searches: Object.keys(store.savedSearches).length,
    collections: Object.keys(store.collections).length,
    compare: store.compare.length,
  }
  const hasData = counts.ads + counts.searches + counts.collections + counts.compare > 0
  const compareIds = store.compare.map((entry) => entry.id).join(',')

  const tabs: TabItem[] = [
    {
      id: 'ads',
      label: mk ? 'Огласи' : 'Ads',
      icon: BookmarkCheck,
      count: counts.ads,
    },
    {
      id: 'searches',
      label: mk ? 'Пребарувања' : 'Searches',
      icon: Search,
      count: counts.searches,
    },
    {
      id: 'collections',
      label: mk ? 'Колекции' : 'Collections',
      icon: FolderHeart,
      count: counts.collections,
    },
  ]

  const listingWord = mk
    ? counts.ads === 1
      ? 'оглас'
      : 'огласи'
    : counts.ads === 1
      ? 'listing'
      : 'listings'
  const searchWord = mk
    ? counts.searches === 1
      ? 'пребарување'
      : 'пребарувања'
    : counts.searches === 1
      ? 'search'
      : 'searches'
  const collectionWord = mk
    ? counts.collections === 1
      ? 'колекција'
      : 'колекции'
    : counts.collections === 1
      ? 'collection'
      : 'collections'

  function retrySync() {
    if (activeUserId === null) return
    void syncSavedItems(locale, activeUserId)
  }

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-start gap-4">
          <span className="border-ink bg-butter shadow-tag mt-1 grid size-12 shrink-0 -rotate-2 place-items-center rounded-2xl border-2">
            <BookmarkCheck aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <output
                aria-live="polite"
                className={cn(
                  'inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.14em] uppercase',
                  syncFailed ? 'text-danger' : 'text-cobalt',
                )}
              >
                <StatusIcon
                  aria-hidden="true"
                  className={cn(
                    'size-3.5 shrink-0',
                    authenticated &&
                      syncStatus === 'syncing' &&
                      'animate-spin motion-reduce:animate-none',
                  )}
                />
                {statusText}
              </output>
              {canRetrySync && (
                <button
                  type="button"
                  onClick={retrySync}
                  className={cn(
                    'inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-colors focus-visible:outline-offset-2',
                    syncFailed
                      ? 'border-danger/40 bg-surface text-danger hover:bg-peachblock/50'
                      : 'border-line bg-surface text-cobalt hover:border-ink hover:bg-butter/40',
                  )}
                >
                  <RefreshCw aria-hidden="true" className="size-3 shrink-0" />
                  {syncFailed ? t(locale, 'saved.sync.retry') : t(locale, 'saved.sync.syncNow')}
                </button>
              )}
            </div>
            <h1 className="font-display mt-1.5 text-[clamp(2rem,4.4vw,3.2rem)] leading-tight font-extrabold tracking-[-0.045em]">
              {mk ? 'Зачувано' : 'Saved'}
            </h1>
            <p className="text-muted mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <BookmarkCheck aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {counts.ads} {listingWord}
              </span>
              <span aria-hidden="true" className="text-line">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Search aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {counts.searches} {searchWord}
              </span>
              <span aria-hidden="true" className="text-line">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FolderHeart aria-hidden="true" className="text-cobalt size-4 shrink-0" />
                {counts.collections} {collectionWord}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start gap-2 sm:items-end">
          <SavedToolbar locale={locale} hydrated={store.hydrated} hasData={hasData} />
          <Link
            to="/$locale/compare"
            params={{ locale }}
            search={store.compare.length > 0 ? { ids: compareIds } : {}}
            className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1.5 text-xs font-bold underline-offset-2 hover:underline"
          >
            <GitCompareArrows aria-hidden="true" className="size-3.5" />
            {mk ? 'Споредба' : 'Compare'} ({counts.compare})
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      </header>

      <nav
        aria-label={mk ? 'Зачувани содржини' : 'Saved content'}
        className="mt-6 flex flex-wrap items-center gap-2"
      >
        {tabs.map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <Link
              key={item.id}
              to="/$locale/saved"
              params={{ locale }}
              search={item.id === 'ads' ? {} : { tab: item.id }}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-[transform,background-color,border-color,color] focus-visible:outline-offset-2',
                active
                  ? 'border-ink bg-ink text-surface shadow-tag -translate-y-0.5'
                  : 'border-line bg-surface text-ink hover:border-ink hover:bg-butter/40',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {item.label}
              <span
                className={cn(
                  'grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-extrabold tabular-nums',
                  active ? 'bg-butter text-ink' : 'bg-canvas text-ink/75',
                )}
              >
                {item.count}
              </span>
            </Link>
          )
        })}
      </nav>

      <section className="mt-6">
        {!store.hydrated ? (
          <SavedSkeleton locale={locale} />
        ) : tab === 'ads' ? (
          <SavedAdsTab locale={locale} savedAds={store.savedAds} collections={store.collections} />
        ) : tab === 'searches' ? (
          <SavedSearchesTab
            locale={locale}
            savedSearches={store.savedSearches}
            taxonomy={taxonomy}
          />
        ) : (
          <SavedCollectionsTab
            locale={locale}
            collections={store.collections}
            savedAds={store.savedAds}
          />
        )}
      </section>

      <CompareTray locale={locale} />
      <SavedAgentTools locale={locale} hydrated={store.hydrated} />
    </div>
  )
}
