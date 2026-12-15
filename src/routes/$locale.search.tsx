import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { SearchPage } from '#/features/search/SearchPage'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { isLocale, t } from '#/lib/i18n'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { getSearchPageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/search')({
  validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
  loaderDeps: ({ search }) => parseSearchUrl({ ...search, view: undefined }),
  loader: ({ deps }) => getSearchPageData({ data: deps }),
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const state = loaderData?.state
    const heading = state?.q
      ? locale === 'mk'
        ? `Огласи за „${state.q}“`
        : `Listings for “${state.q}”`
      : t(locale, 'search.title')
    const count = loaderData ? formatNumber(loaderData.result.total, locale) : ''
    const title = `${heading}${count ? ` — ${count} ${t(locale, 'search.results')}` : ''} | reklama55`
    const description =
      locale === 'mk'
        ? 'Пребарај огласи по категорија, локација и цена. Промотивните резултати се одвоени од органските.'
        : 'Search listings by category, location and price. Promoted results are kept separate from organic ones.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
      ],
    }
  },
  component: SearchRoute,
  errorComponent: SearchError,
  notFoundComponent: SearchNotFound,
})

function SearchRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    <SearchPage
      locale={locale}
      state={data.state}
      result={data.result}
      taxonomy={data.taxonomy}
      filterSchema={data.filterSchema}
      enrichments={data.enrichments}
      urlView={search.view === 'grid' ? 'grid' : undefined}
    />
  )
}

function SearchError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={t(locale, 'search.error.title')}
      body={t(locale, 'search.error.body')}
    />
  )
}

function SearchNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={locale === 'mk' ? 'Оваа страница не постои.' : 'This page does not exist.'}
      body={
        locale === 'mk'
          ? 'Врати се на пребарувањето и пробај повторно.'
          : 'Go back to search and try again.'
      }
    />
  )
}
