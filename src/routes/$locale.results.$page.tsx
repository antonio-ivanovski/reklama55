import { createFileRoute, notFound } from '@tanstack/react-router'

import { DiscoveryResultsPagination } from '#/components/DiscoveryPagination'
import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { SearchPage } from '#/features/search/SearchPage'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import {
  discoveryBrowseState,
  discoveryResultsPath,
  discoveryResultsUrl,
  parseDiscoveryResultsPage,
} from '#/lib/discovery-pagination'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { searchCardForState } from '#/lib/og-card'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { buildSearchSummary, summaryAdsFrom } from '#/lib/page-summary'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { visibleTimelineAds } from '#/lib/search-timeline'
import { breadcrumbJsonLd, categoryLandingPath, type BreadcrumbItem } from '#/lib/seo'
import { getDiscoveryResultsPageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/results/$page')({
  validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
  loaderDeps: ({ search }) => parseSearchUrl({ ...search, view: undefined }),
  loader: async ({ deps, params }) => {
    const page = parseDiscoveryResultsPage(params.page)
    if (page === null) throw notFound()
    const state = discoveryBrowseState(deps)
    if (!state) throw notFound()
    const data = await getDiscoveryResultsPageData({ data: { page, state } })
    if (!data) throw notFound()
    return data
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const page = parseDiscoveryResultsPage(params.page)
    if (!loaderData || page === null) {
      return buildFallbackPageHead({
        locale,
        urlPath: page ? `/${locale}/results/${page}` : `/${locale}/results`,
      })
    }
    const state: SearchUrlState = loaderData.state
    const summary = buildSearchSummary(locale, {
      state,
      taxonomy: loaderData.taxonomy,
      filterSchema: loaderData.filterSchema,
      total: loaderData.result.total,
      ads: summaryAdsFrom(visibleTimelineAds(loaderData.result.timeline), 3),
    })
    const pageLabel = locale === 'mk' ? `Страница ${page}` : `Page ${page}`
    const titleBase = summary.title.replace(/\s*\|\s*reklama55$/u, '')
    return buildPageHead({
      locale,
      title: `${titleBase} — ${pageLabel} | reklama55`,
      shareTitle: `${summary.shareTitle} — ${pageLabel}`,
      description: summary.description,
      imageAlt: summary.imageAlt,
      canonicalUrl: discoveryResultsUrl(locale, page, state),
      card: searchCardForState(state),
      robots: 'noindex-follow',
    })
  },
  component: DiscoveryResultsRoute,
  errorComponent: DiscoveryResultsError,
  notFoundComponent: DiscoveryResultsNotFound,
})

function DiscoveryResultsRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const { view } = Route.useSearch()
  const pageLabel = locale === 'mk' ? `Страница ${data.page}` : `Page ${data.page}`
  const categoryPath = categoryBreadcrumb(data.taxonomy.categories, data.state.cat ?? null)
  const currentUrl = discoveryResultsPath(locale, data.page, data.state)
  const breadcrumbItems: BreadcrumbItem[] = [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    ...categoryPath.map((category) => ({
      name: categoryOptionLabel(locale, category),
      path: categoryLandingPath(locale, category.id),
    })),
    { name: pageLabel, path: currentUrl },
  ]
  return (
    <>
      <JsonLd data={breadcrumbJsonLd(breadcrumbItems)} />
      <SearchPage
        locale={locale}
        state={data.state}
        result={data.result}
        taxonomy={data.taxonomy}
        filterSchema={data.filterSchema}
        staticPage
        urlView={view === 'grid' ? 'grid' : undefined}
        discoveryPagination={
          <DiscoveryResultsPagination
            locale={locale}
            state={data.state}
            page={data.page}
            hasNext={data.result.nextCursor !== null}
          />
        }
      />
    </>
  )
}

function DiscoveryResultsError() {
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

function DiscoveryResultsNotFound() {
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
