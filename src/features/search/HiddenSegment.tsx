import { useId, useState, type ReactNode } from 'react'

import type { AdSummary, Locale, SearchHiddenSegment } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { SearchUrlState } from '#/lib/search-params'
import type { LoadHiddenSearchResponse } from '#/lib/search-stream'

interface HiddenSegmentProps {
  locale: Locale
  state: SearchUrlState
  segment: SearchHiddenSegment
  loadHidden: (input: {
    state: SearchUrlState
    cursor: string
  }) => Promise<LoadHiddenSearchResponse>
  renderItems: (items: AdSummary[]) => ReactNode
}

/**
 * Collapsed timeline divider for a contiguous run of hidden invalid-price
 * listings. Expands lazily in place with bounded continuation chunks and
 * collapses back without losing loaded items.
 */
export function HiddenSegment({
  locale,
  state,
  segment,
  loadHidden,
  renderItems,
}: HiddenSegmentProps) {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [items, setItems] = useState<AdSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [nextCursor, setNextCursor] = useState<string | null>(null)

  const countLabel =
    locale === 'mk'
      ? `${formatNumber(segment.count, locale)} ${segment.count === 1 ? 'оглас' : 'огласи'} ${t(locale, 'search.hidden.invalidPrice')}`
      : `${formatNumber(segment.count, locale)} ${segment.count === 1 ? 'listing' : 'listings'} ${t(locale, 'search.hidden.invalidPrice')}`

  async function loadChunk(cursor: string, initial: boolean): Promise<void> {
    if (loading) return
    setLoading(true)
    setError(false)
    try {
      const response = await loadHidden({ state, cursor })
      if (!response.ok) {
        setError(true)
        return
      }
      const existing = initial ? [] : items
      const remaining = Math.max(0, segment.count - existing.length)
      const seen = new Set(existing.map((ad) => ad.id))
      const additions: AdSummary[] = []
      for (const ad of response.items) {
        if (additions.length >= remaining) break
        if (seen.has(ad.id)) continue
        seen.add(ad.id)
        additions.push(ad)
      }
      const merged = [...existing, ...additions]
      setItems(merged)
      setLoaded(true)
      setNextCursor(response.nextCursor)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }

  function toggle(): void {
    if (expanded) {
      setExpanded(false)
      return
    }
    setExpanded(true)
    if (!loaded && !loading) void loadChunk(segment.cursor, true)
  }

  function retry(): void {
    const cursor = items.length === 0 ? segment.cursor : (nextCursor ?? segment.cursor)
    void loadChunk(cursor, items.length === 0)
  }

  function loadMore(): void {
    if (!nextCursor || loading) return
    void loadChunk(nextCursor, false)
  }

  const canLoadMore =
    loaded && !error && items.length < segment.count && nextCursor !== null && !loading

  return (
    <div className="col-span-full w-full">
      <div className="flex w-full items-center gap-3 py-1">
        <span aria-hidden="true" className="bg-line h-px flex-1" />
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={toggle}
          className="text-muted hover:text-cobalt inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-bold transition-colors"
        >
          <span>{countLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            {expanded ? t(locale, 'search.hidden.hide') : t(locale, 'search.hidden.show')}
          </span>
        </button>
        <span aria-hidden="true" className="bg-line h-px flex-1" />
      </div>

      {expanded && (
        <div id={panelId} className="flex w-full flex-col gap-3 pt-1">
          {items.length > 0 && renderItems(items)}
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-center gap-3 text-center text-xs font-semibold text-red-700"
            >
              <span>{t(locale, 'search.hidden.error')}</span>
              <button
                type="button"
                onClick={retry}
                className="border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt inline-flex h-8 items-center rounded-full border px-3 text-xs font-bold transition-colors"
              >
                {t(locale, 'common.retry')}
              </button>
            </div>
          )}
          {loading && items.length === 0 && (
            <output className="text-muted block text-center text-xs font-semibold">
              {t(locale, 'common.loading')}
            </output>
          )}
          {canLoadMore && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                className="border-line bg-surface text-ink hover:border-cobalt hover:text-cobalt inline-flex h-9 items-center rounded-full border px-4 text-xs font-bold transition-colors"
              >
                {t(locale, 'search.hidden.loadMore')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
