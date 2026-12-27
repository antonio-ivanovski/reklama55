import { createFileRoute, redirect } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { SearchPage } from '#/features/search/SearchPage'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import { curatedCategoryHubSlugForSearch } from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { searchCardForState } from '#/lib/og-card'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { buildSearchSummary, summaryAdsFrom } from '#/lib/page-summary'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { visibleTimelineAds } from '#/lib/search-timeline'
import {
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
  validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
  loaderDeps: ({ search }) => parseSearchUrl({ ...search, view: undefined }),
  loader: ({ deps, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const hubSlug = curatedCategoryHubSlugForSearch(deps)
    if (hubSlug) {
      throw redirect({
        to: '/$locale/c/$slug',
        params: { locale, slug: hubSlug },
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
    const indexable = isIndexableSearchLanding(state, loaderData.result.total)
    const canonical = searchPageUrl(locale, state)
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
