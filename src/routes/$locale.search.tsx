import { createFileRoute, redirect } from '@tanstack/react-router'

import { DiscoveryPagination } from '#/components/DiscoveryPagination'
import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { SearchPage } from '#/features/search/SearchPage'
import { browseLandingSlug } from '#/lib/browse'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import { curatedCategoryHubSlugForSearch } from '#/lib/category-hubs'
import {
  discoveryBrowseState,
  discoveryFirstPagePath,
  discoveryResultsPath,
  legacySearchPageParam,
  parseDiscoveryResultsPage,
} from '#/lib/discovery-pagination'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { searchCardForState } from '#/lib/og-card'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { buildSearchSummary, summaryAdsFrom } from '#/lib/page-summary'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { visibleTimelineAds } from '#/lib/search-timeline'
import {
  absoluteUrl,
  breadcrumbJsonLd,
  categoryLandingPath,
  isIndexableSearchLanding,
  searchAlternateUrls,
  searchItemListJsonLd,
  searchPageUrl,
  type BreadcrumbItem,
} from '#/lib/seo'
import { getSearchPageViewData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/search')({
  validateSearch: (search: Record<string, unknown>): SearchUrlState & { mode?: 'all' } => ({
    ...parseSearchUrl(search),
    ...(search.mode === 'all' ? { mode: 'all' } : {}),
  }),
  loaderDeps: ({ search }) => ({
    ...parseSearchUrl({ ...search, view: undefined }),
    ...(search.mode === 'all' ? { mode: search.mode } : {}),
  }),
  loader: ({ deps, params, location }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    // A hub is a preview. Keep a way back to the complete newest-first stream
    // and its filters without sending the visitor straight back to the hub.
    if (deps.mode === 'all') return getSearchPageViewData({ data: parseSearchUrl(deps) })
    const cleanState = discoveryBrowseState(deps)
    const legacyPageRaw = legacySearchPageParam(location.searchStr)
    const legacyPage =
      cleanState && legacyPageRaw !== null ? parseDiscoveryResultsPage(legacyPageRaw) : null
    if (cleanState && legacyPage !== null) {
      throw redirect({
        href: discoveryResultsPath(locale, legacyPage, cleanState),
        statusCode: 301,
      })
    }
    const hubSlug = curatedCategoryHubSlugForSearch(deps)
    if (hubSlug) {
      throw redirect({
        to: '/$locale/c/$slug',
        params: { locale, slug: hubSlug },
        statusCode: 301,
      })
    }
    const browseSlug = browseLandingSlug(deps)
    if (browseSlug) {
      throw redirect({
        href: `/${locale}/browse/${encodeURIComponent(browseSlug)}`,
        statusCode: 301,
      })
    }
    if (cleanState && legacyPageRaw !== null) {
      throw redirect({
        href: discoveryFirstPagePath(locale, cleanState),
        statusCode: 301,
      })
    }
    return getSearchPageViewData({ data: deps })
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    if (!loaderData) {
      return buildFallbackPageHead({ locale, urlPath: `/${locale}/search` })
    }
    const state: SearchUrlState = loaderData.state
    const summary = buildSearchSummary(locale, {
      state,
      taxonomy: loaderData.taxonomy,
      filterSchema: loaderData.filterSchema,
      total: loaderData.result.total,
      ads: summaryAdsFrom(visibleTimelineAds(loaderData.result.timeline), 3),
    })
    const unsorted = { ...state, sort: undefined }
    const hub = curatedCategoryHubSlugForSearch(unsorted)
    const browse = browseLandingSlug(unsorted)
    const indexable = !hub && !browse && isIndexableSearchLanding(state, loaderData.result.total)
    const canonical = hub
      ? absoluteUrl(`/${locale}/c/${hub}`)
      : browse
        ? absoluteUrl(`/${locale}/browse/${browse}`)
        : searchPageUrl(locale, state)
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      imageAlt: summary.imageAlt,
      canonicalUrl: canonical,
      ...(indexable ? { alternates: searchAlternateUrls(state) } : {}),
      card: searchCardForState(state),
      robots: indexable ? 'index' : 'noindex-follow',
    })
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
  const categoryPath = categoryBreadcrumb(data.taxonomy.categories, data.state.cat ?? null)
  const currentUrl = searchPageUrl(locale, data.state)
  const cleanState = discoveryBrowseState(data.state)
  const renderFirstContinuation =
    cleanState && data.result.nextCursor !== null
      ? (onLoadMore: () => void) => (
          <DiscoveryPagination locale={locale} state={cleanState} hasNext onLoadMore={onLoadMore} />
        )
      : undefined
  const breadcrumbItems: BreadcrumbItem[] = [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    ...categoryPath.map((category, index) => ({
      name: categoryOptionLabel(locale, category),
      path:
        index === categoryPath.length - 1 ? currentUrl : categoryLandingPath(locale, category.id),
    })),
  ]
  return (
    <>
      <JsonLd
        data={[
          breadcrumbJsonLd(breadcrumbItems),
          searchItemListJsonLd(locale, { items: visibleTimelineAds(data.result.timeline) }),
        ]}
      />
      <SearchPage
        locale={locale}
        state={data.state}
        result={data.result}
        taxonomy={data.taxonomy}
        filterSchema={data.filterSchema}
        urlView={search.view === 'grid' ? 'grid' : undefined}
        fullStream={search.mode === 'all'}
        renderFirstContinuation={renderFirstContinuation}
      />
    </>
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
