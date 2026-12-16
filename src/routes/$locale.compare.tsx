import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { ComparePage } from '#/features/compare/ComparePage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { MAX_COMPARE } from '#/lib/local-store'
import { compareCardForIds } from '#/lib/og-card'
import { buildPageHead } from '#/lib/page-head'
import { buildCompareSummary } from '#/lib/page-summary'
import { getCompareCardData } from '#/server/public.functions'

export interface CompareSearchParams {
  ids?: string
}

/** Parses a comma-separated `ids` param into up to 4 unique positive integers. */
export function parseCompareIds(raw: unknown): number[] {
  if (typeof raw !== 'string' && typeof raw !== 'number') return []
  const seen = new Set<number>()
  const ids: number[] = []
  for (const part of String(raw).split(',')) {
    if (ids.length >= MAX_COMPARE) break
    const value = Number(part.trim())
    if (!Number.isInteger(value) || value <= 0 || seen.has(value)) continue
    seen.add(value)
    ids.push(value)
  }
  return ids
}

function validateCompareSearch(search: Record<string, unknown>): CompareSearchParams {
  const ids = parseCompareIds(search.ids)
  return ids.length > 0 ? { ids: ids.join(',') } : {}
}

export const Route = createFileRoute('/$locale/compare')({
  validateSearch: (search: Record<string, unknown>): CompareSearchParams =>
    validateCompareSearch(search),
  loaderDeps: ({ search }) => ({ ids: parseCompareIds(search.ids) }),
  loader: ({ deps }) =>
    deps.ids.length > 0 ? getCompareCardData({ data: { ids: deps.ids } }) : { ads: [] },
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const ads = loaderData?.ads ?? []
    const summary = buildCompareSummary(locale, ads)
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      imageAlt: summary.imageAlt,
      path: '/compare',
      card: compareCardForIds(ads.map((ad) => ad.id)),
      robots: 'noindex-follow',
    })
  },
  component: CompareRoute,
  errorComponent: CompareError,
})

function CompareRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const search = Route.useSearch()
  const urlIds = parseCompareIds(search.ids)
  return <ComparePage locale={locale} urlIds={urlIds} />
}

function CompareError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={
        locale === 'mk' ? 'Споредбата не може да се прикаже.' : 'The comparison cannot be shown.'
      }
      body={
        locale === 'mk'
          ? 'Проблемот е на страницата. Пробај повторно за момент.'
          : 'Something went wrong on this page. Try again in a moment.'
      }
    />
  )
}
