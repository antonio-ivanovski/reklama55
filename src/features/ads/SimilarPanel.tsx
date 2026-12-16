import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Check, Inbox, RefreshCw, RotateCcw, Search, Sparkles, TriangleAlert } from 'lucide-react'
import { useId, useState, useSyncExternalStore, type ReactNode } from 'react'

import { ResultCard } from '#/features/search/ResultCard'
import { cn } from '#/lib/cn'
import type { AdSummary, Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import { SIMILAR_MODES, type SimilarChoice, type SimilarMode } from '#/lib/similar'
import { getSimilarAdsData } from '#/server/public.functions'

import {
  SimilarMatchContext,
  displaySimilarChoice,
  isSimilarChoiceBlocked,
  toggleSimilarChoice,
  useSimilarMatchContext,
  type SimilarMatchValue,
} from './similar-match'

export { toggleSimilarChoice } from './similar-match'

const SIMILAR_STALE_TIME_MS = 5 * 60_000
const EMPTY_CHOICES: SimilarChoice[] = []
const EMPTY_SELECTED: string[] = []

function subscribeHydration() {
  return () => undefined
}

function getClientReady() {
  return true
}

function getServerReady() {
  return false
}

interface SimilarPanelStrings {
  subtitle: string
  modeLabel: string
  modes: Record<SimilarMode, string>
  specsLabel: string
  chooseParentFirst: (parent: string) => string
  dependentHint: (parents: string) => string
  viewAll: string
  loading: string
  updating: string
  errorTitle: string
  errorBody: string
  emptyTitle: string
  emptyBody: string
  reset: string
  resultCount: (count: string) => string
}

const STRINGS: Record<Locale, SimilarPanelStrings> = {
  mk: {
    subtitle: 'Одбери кои карактеристики да се совпаѓаат или промени го начинот на совпаѓање.',
    modeLabel: 'Начин на совпаѓање',
    modes: {
      auto: 'Најблиски',
      alternatives: 'Алтернативи',
      price: 'Слична цена',
    },
    specsLabel: 'Совпаѓај по карактеристики',
    chooseParentFirst: (parent) => `Прво избери ${parent}`,
    dependentHint: (parents) => `Прво избери ${parents} за зависните карактеристики.`,
    viewAll: 'Види сите резултати',
    loading: 'Се вчитуваат слични огласи…',
    updating: 'Се ажурираат сличните огласи…',
    errorTitle: 'Сличните огласи не се вчитаа.',
    errorBody: 'Проблемот е привремен. Пробај повторно.',
    emptyTitle: 'Нема слични огласи за овој избор.',
    emptyBody: 'Избери помалку карактеристики или пробај друг начин на совпаѓање.',
    reset: 'Врати автоматско совпаѓање',
    resultCount: (count) => `${count} слични огласи`,
  },
  en: {
    subtitle: 'Choose which details should match or change how they are matched.',
    modeLabel: 'Matching mode',
    modes: {
      auto: 'Best match',
      alternatives: 'Alternatives',
      price: 'Similar price',
    },
    specsLabel: 'Match on details',
    chooseParentFirst: (parent) => `Choose ${parent} first`,
    dependentHint: (parents) => `Choose ${parents} first for dependent details.`,
    viewAll: 'View all results',
    loading: 'Loading similar listings…',
    updating: 'Updating similar listings…',
    errorTitle: 'Similar listings could not load.',
    errorBody: 'Something went wrong for now. Try again.',
    emptyTitle: 'No similar listings match this choice.',
    emptyBody: 'Choose fewer details or try a different matching mode.',
    reset: 'Reset matching',
    resultCount: (count) => `${count} similar listings`,
  },
}

export interface SimilarPanelContentProps {
  locale: Locale
  mode: SimilarMode
  choices: SimilarChoice[]
  selected: string[]
  items: AdSummary[]
  search: SearchUrlState | null
  loading: boolean
  updating: boolean
  failed: boolean
  canReset: boolean
  onModeChange: (mode: SimilarMode) => void
  onToggleChoice: (key: string) => void
  onRetry: () => void
  onReset: () => void
}

/**
 * Presentational similar-listings section: matching modes, selectable mapped
 * specs, view-all search link and loading/error/empty states.
 */
export function SimilarPanelContent({
  locale,
  mode,
  choices,
  selected,
  items,
  search,
  loading,
  updating,
  failed,
  canReset,
  onModeChange,
  onToggleChoice,
  onRetry,
  onReset,
}: SimilarPanelContentProps) {
  const headingId = useId()
  const dependencyHintId = useId()
  const strings = STRINGS[locale]
  const activeSet = new Set(selected)
  const displayChoices = choices.map((choice) => ({
    choice,
    ...displaySimilarChoice(choice, locale),
  }))
  const parentLabels = new Map(displayChoices.map((item) => [item.choice.key, item.label]))
  const blockedParents: string[] = []
  for (const item of displayChoices) {
    if (isSimilarChoiceBlocked(item.choice, activeSet)) {
      const parentLabel =
        parentLabels.get(item.choice.parentKey ?? '') ?? item.choice.parentKey ?? ''
      if (parentLabel && !blockedParents.includes(parentLabel)) {
        blockedParents.push(parentLabel)
      }
    }
  }
  const hasControls = !loading && !failed
  const statusBusy = loading || updating
  const statusText = failed
    ? ''
    : loading
      ? strings.loading
      : updating
        ? strings.updating
        : strings.resultCount(formatNumber(items.length, locale))

  return (
    <section aria-labelledby={headingId} aria-busy={statusBusy || undefined} className="min-w-0">
      <div className="flex flex-col gap-4 pr-12 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2
            id={headingId}
            className="font-display flex items-center gap-2.5 text-[clamp(1.5rem,2.6vw,2.1rem)] font-extrabold tracking-[-0.04em] text-balance"
          >
            <Sparkles aria-hidden="true" className="text-signal size-5 shrink-0 sm:size-6" />
            {t(locale, 'ad.similar')}
          </h2>
          {!loading && !failed && (
            <p className="text-muted mt-2 max-w-2xl text-sm leading-relaxed font-semibold">
              {strings.subtitle}
            </p>
          )}
        </div>
        {!loading && !failed && search && (
          <Link
            to="/$locale/search"
            params={{ locale }}
            search={search}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas inline-flex min-h-10 shrink-0 items-center justify-center gap-2 self-start rounded-full border px-4 text-[13px] font-bold transition-colors focus-visible:outline-offset-2 sm:self-auto"
          >
            <Search aria-hidden="true" className="text-cobalt size-4 shrink-0" />
            {strings.viewAll}
          </Link>
        )}
      </div>

      <output
        aria-live="polite"
        className={cn(
          statusBusy
            ? 'text-muted mt-5 inline-flex min-h-6 items-center gap-2 text-sm font-semibold'
            : 'sr-only',
        )}
      >
        {statusBusy && (
          <span
            aria-hidden="true"
            className="border-line border-t-cobalt size-4 shrink-0 rounded-full border-2 motion-safe:animate-spin"
          />
        )}
        {statusText}
      </output>

      {loading && (
        <div
          aria-hidden="true"
          className="mt-4 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex min-w-0 flex-col gap-3">
              <span className="rounded-card border-line bg-canvas block aspect-[4/3] border motion-safe:animate-pulse" />
              <span className="bg-canvas block h-4 w-4/5 rounded-full motion-safe:animate-pulse" />
              <span className="bg-canvas block h-4 w-1/2 rounded-full motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      )}

      {!loading && failed && (
        <div
          role="alert"
          className="rounded-card border-ink/15 bg-surface shadow-card mt-6 flex flex-col items-start gap-3 border p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <span className="border-ink/10 bg-peachblock text-ink grid size-9 shrink-0 place-items-center rounded-xl border">
              <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            </span>
            <div>
              <p className="text-ink text-sm font-extrabold">{strings.errorTitle}</p>
              <p className="text-muted mt-1 text-sm leading-relaxed">{strings.errorBody}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={updating}
            className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[13px] font-bold transition-colors focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('size-4 shrink-0', updating && 'motion-safe:animate-spin')}
            />
            {t(locale, 'common.retry')}
          </button>
        </div>
      )}

      {hasControls && (
        <div className="mt-5 flex flex-col gap-3.5">
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="text-muted text-[11px] font-extrabold tracking-[0.12em] uppercase">
              {strings.modeLabel}
            </legend>
            <div className="border-line bg-surface mt-2 inline-flex flex-wrap gap-1 rounded-full border p-1">
              {SIMILAR_MODES.map((item) => {
                const active = mode === item
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onModeChange(item)}
                    className={cn(
                      'focus-visible:outline-offset-2 inline-flex h-9 items-center rounded-full px-3.5 text-xs font-bold transition-colors',
                      active ? 'bg-ink text-surface' : 'text-ink/75 hover:bg-canvas hover:text-ink',
                    )}
                  >
                    {strings.modes[item]}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {choices.length > 0 && (
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="text-muted text-[11px] font-extrabold tracking-[0.12em] uppercase">
                {strings.specsLabel}
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {displayChoices.map((item) => {
                  const active = activeSet.has(item.choice.key)
                  const blocked = isSimilarChoiceBlocked(item.choice, activeSet)
                  const parentLabel =
                    parentLabels.get(item.choice.parentKey ?? '') ?? item.choice.parentKey ?? ''
                  return (
                    <button
                      key={item.choice.key}
                      type="button"
                      aria-label={`${item.label}: ${item.value}`}
                      aria-pressed={active}
                      disabled={blocked}
                      aria-describedby={blocked ? dependencyHintId : undefined}
                      title={blocked ? strings.chooseParentFirst(parentLabel) : undefined}
                      onClick={() => onToggleChoice(item.choice.key)}
                      className={cn(
                        'focus-visible:outline-offset-2 inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-[12.5px] leading-snug font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                        active
                          ? 'border-ink bg-ink text-surface'
                          : blocked
                            ? 'border-line bg-canvas text-ink/60'
                            : 'border-line bg-surface text-ink hover:border-ink hover:bg-canvas',
                      )}
                    >
                      {active && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                      <span className="min-w-0 break-words">
                        <span lang={item.labelLang}>{item.label}</span>
                        <span className="opacity-60">{': '}</span>
                        <strong className="font-extrabold" lang={item.valueLang}>
                          {item.value}
                        </strong>
                      </span>
                    </button>
                  )
                })}
              </div>
              {blockedParents.length > 0 && (
                <p
                  id={dependencyHintId}
                  className="text-muted mt-2 text-xs leading-relaxed font-semibold"
                >
                  {strings.dependentHint(blockedParents.join(', '))}
                </p>
              )}
            </fieldset>
          )}
        </div>
      )}

      {!loading && !failed && items.length === 0 && (
        <div className="rounded-card border-ink/20 bg-surface mt-6 flex flex-col items-center gap-3 border border-dashed px-6 py-10 text-center">
          <span className="border-ink/10 bg-canvas text-muted grid size-11 shrink-0 place-items-center rounded-xl border">
            <Inbox aria-hidden="true" className="size-5 shrink-0" />
          </span>
          <div className="max-w-md">
            <p className="text-ink text-base font-extrabold">{strings.emptyTitle}</p>
            <p className="text-muted mt-1 text-sm leading-relaxed">{strings.emptyBody}</p>
          </div>
          {canReset && (
            <button
              type="button"
              onClick={onReset}
              className="border-line bg-surface text-ink hover:border-ink hover:bg-canvas mt-1 inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-[13px] font-bold transition-colors focus-visible:outline-offset-2"
            >
              <RotateCcw aria-hidden="true" className="size-4 shrink-0" />
              {strings.reset}
            </button>
          )}
        </div>
      )}

      {!loading && !failed && items.length > 0 && (
        <div
          aria-busy={updating || undefined}
          className="mt-6 grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        >
          {items.map((item) => (
            <ResultCard key={item.id} ad={item} locale={locale} />
          ))}
        </div>
      )}
    </section>
  )
}

interface SimilarLoaderInput {
  id: number
  mode: SimilarMode
  selected?: string[]
}

export interface SimilarLoaderResponse {
  items: AdSummary[]
  choices: SimilarChoice[]
  selected: string[]
  search: SearchUrlState | null
}

export type SimilarLoader = (input: { data: SimilarLoaderInput }) => Promise<SimilarLoaderResponse>

const defaultLoadSimilar: SimilarLoader = async ({ data }) => await getSimilarAdsData({ data })

async function fetchSimilarAds(
  adId: number,
  mode: SimilarMode,
  selected: string[] | null,
  loadSimilar: SimilarLoader,
) {
  const request: SimilarLoaderInput = { id: adId, mode }
  if (selected !== null) request.selected = selected
  return await loadSimilar({ data: request })
}

function useSimilarMatchState(
  adId: number,
  loadSimilar: SimilarLoader = defaultLoadSimilar,
): SimilarMatchValue {
  const ready = useSyncExternalStore(subscribeHydration, getClientReady, getServerReady)
  const [mode, setMode] = useState<SimilarMode>('auto')
  const [selectedOverride, setSelectedOverride] = useState<string[] | null>(null)

  const query = useQuery({
    queryKey: ['ad-similar', adId, mode, selectedOverride] as const,
    queryFn: () => fetchSimilarAds(adId, mode, selectedOverride, loadSimilar),
    enabled: ready && Number.isInteger(adId) && adId > 0,
    staleTime: SIMILAR_STALE_TIME_MS,
    placeholderData: keepPreviousData,
  })

  const data = query.data
  const choices = data?.choices ?? EMPTY_CHOICES
  const selected = query.isPlaceholderData
    ? (selectedOverride ?? data?.selected ?? EMPTY_SELECTED)
    : (data?.selected ?? selectedOverride ?? EMPTY_SELECTED)
  const loading = !query.isError && data === undefined
  const updating = query.isFetching && !loading

  function handleModeChange(nextMode: SimilarMode) {
    if (nextMode === mode) return
    setMode(nextMode)
    setSelectedOverride(null)
  }

  function handleToggleChoice(key: string) {
    const next = toggleSimilarChoice(choices, selected, key)
    if (next === null) return
    setSelectedOverride(next)
  }

  function handleReset() {
    setMode('auto')
    setSelectedOverride(null)
  }

  return {
    adId,
    mode,
    choices,
    selected,
    items: data?.items ?? [],
    search: query.isPlaceholderData ? null : (data?.search ?? null),
    loading,
    updating,
    failed: query.isError,
    canReset: mode !== 'auto' || selectedOverride !== null,
    onModeChange: handleModeChange,
    onToggleChoice: handleToggleChoice,
    onRetry: () => {
      void query.refetch()
    },
    onReset: handleReset,
  }
}

function contentPropsFromState(state: SimilarMatchValue, locale: Locale): SimilarPanelContentProps {
  return {
    locale,
    mode: state.mode,
    choices: state.choices,
    selected: state.selected,
    items: state.items,
    search: state.search,
    loading: state.loading,
    updating: state.updating,
    failed: state.failed,
    canReset: state.canReset,
    onModeChange: state.onModeChange,
    onToggleChoice: state.onToggleChoice,
    onRetry: state.onRetry,
    onReset: state.onReset,
  }
}

/**
 * Shares one deferred similar-matching query and selection state between the
 * ad details spec grid and the similar panel. Remounts (keyed by adId) when
 * navigating to another ad so no query, choices or selection can leak.
 */
export function SimilarMatchProvider({ adId, children }: { adId: number; children: ReactNode }) {
  return (
    <SimilarMatchProviderForAd key={adId} adId={adId}>
      {children}
    </SimilarMatchProviderForAd>
  )
}

function SimilarMatchProviderForAd({ adId, children }: { adId: number; children: ReactNode }) {
  const state = useSimilarMatchState(adId)
  return <SimilarMatchContext.Provider value={state}>{children}</SimilarMatchContext.Provider>
}

function SimilarPanelStandalone({
  adId,
  locale,
  loadSimilar,
}: {
  adId: number
  locale: Locale
  loadSimilar?: SimilarLoader
}) {
  const state = useSimilarMatchState(adId, loadSimilar)
  return <SimilarPanelContent {...contentPropsFromState(state, locale)} />
}

/**
 * Standalone deferred similar-ads section with its own query. Fetches only
 * after client hydration/first paint, supports matching modes plus exact
 * mapped spec selection, and reuses shared ad-page state when provided.
 */
export function SimilarPanel({
  adId,
  locale,
  loadSimilar,
}: {
  adId: number
  locale: Locale
  loadSimilar?: SimilarLoader
}) {
  const shared = useSimilarMatchContext()
  if (shared && shared.adId === adId) {
    return <SimilarPanelContent {...contentPropsFromState(shared, locale)} />
  }
  return <SimilarPanelStandalone key={adId} adId={adId} locale={locale} loadSimilar={loadSimilar} />
}
