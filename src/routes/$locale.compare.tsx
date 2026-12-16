import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { ComparePage } from '#/features/compare/ComparePage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { MAX_COMPARE } from '#/lib/local-store'
import { buildPageHead } from '#/lib/page-head'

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
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title = locale === 'mk' ? 'Спореди огласи — reklama55' : 'Compare listings — reklama55'
    const description =
      locale === 'mk'
        ? 'Спореди до четири огласи еден до друг: цена, локација, категорија и спецификации со јасно означени разлики.'
        : 'Compare up to four listings side by side: price, location, category and specs with differences clearly marked.'
    return buildPageHead({
      locale,
      title,
      description,
      path: '/compare',
      card: { kind: 'compare' },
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
