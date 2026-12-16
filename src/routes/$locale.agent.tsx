import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { AgentChatPage } from '#/features/agent/AgentChatPage'
import type { AgentRequestContext } from '#/lib/agent/chat'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'

export interface AgentSearchParams {
  ad?: number
  q?: string
  cat?: number
  city?: number
  priceFrom?: number
  priceTo?: number
}

function parsePositiveInt(value: unknown, max: number): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value.trim())
        ? Number(value)
        : Number.NaN
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) return undefined
  return parsed
}

function validateAgentSearch(search: Record<string, unknown>): AgentSearchParams {
  const params: AgentSearchParams = {}
  const ad = parsePositiveInt(search.ad, 1_000_000_000)
  if (ad !== undefined) params.ad = ad
  if (typeof search.q === 'string') {
    const q = search.q.trim().slice(0, 80)
    if (q) params.q = q
  }
  const cat = parsePositiveInt(search.cat, 1_000_000_000)
  if (cat !== undefined) params.cat = cat
  const city = parsePositiveInt(search.city, 1_000_000_000)
  if (city !== undefined) params.city = city
  const priceFrom = parsePositiveInt(search.priceFrom, 1_000_000_000)
  if (priceFrom !== undefined) params.priceFrom = priceFrom
  const priceTo = parsePositiveInt(search.priceTo, 1_000_000_000)
  if (priceTo !== undefined) params.priceTo = priceTo
  return params
}

export const Route = createFileRoute('/$locale/agent')({
  validateSearch: (search: Record<string, unknown>): AgentSearchParams =>
    validateAgentSearch(search),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk' ? 'AI асистент за огласи — reklama55' : 'AI listings assistant — reklama55'
    const description =
      locale === 'mk'
        ? 'Опиши што бараш со свои зборови: асистентот пребарува огласи, проверува цени, споредува и ти помага да избереш.'
        : 'Describe what you need in your own words: the assistant searches listings, checks prices, compares and helps you shortlist.'
    const canonical = absoluteUrl(`/${locale}/agent`)
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: canonical },
        { property: 'og:locale', content: ogLocale(locale) },
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls('/agent')),
    }
  },
  component: AgentRoute,
  errorComponent: AgentError,
})

function AgentRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const search = Route.useSearch()
  const hasSearchContext =
    search.q !== undefined ||
    search.cat !== undefined ||
    search.city !== undefined ||
    search.priceFrom !== undefined ||
    search.priceTo !== undefined
  const context: AgentRequestContext | undefined =
    search.ad !== undefined || hasSearchContext
      ? {
          ...(search.ad !== undefined ? { adId: search.ad } : {}),
          ...(hasSearchContext
            ? {
                search: {
                  ...(search.q !== undefined ? { q: search.q } : {}),
                  ...(search.cat !== undefined ? { cat: search.cat } : {}),
                  ...(search.city !== undefined ? { city: search.city } : {}),
                  ...(search.priceFrom !== undefined ? { priceFrom: search.priceFrom } : {}),
                  ...(search.priceTo !== undefined ? { priceTo: search.priceTo } : {}),
                },
              }
            : {}),
        }
      : undefined
  return (
    <AgentChatPage key={`${locale}-${JSON.stringify(search)}`} locale={locale} context={context} />
  )
}

function AgentError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={locale === 'mk' ? 'Асистентот не се вчита.' : 'The assistant failed to load.'}
      body={
        locale === 'mk'
          ? 'Пробај повторно — страницата не менува податоци и може безбедно да се превчита.'
          : 'Try again — the page does not change any data and can be safely reloaded.'
      }
    />
  )
}
