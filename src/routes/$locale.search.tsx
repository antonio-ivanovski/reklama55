import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { SearchPage } from '#/features/search/SearchPage'
import { categoryBreadcrumb, categoryOptionLabel } from '#/lib/categories'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { isLocale, t } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'
import { visibleTimelineAds } from '#/lib/search-timeline'
import {
  breadcrumbJsonLd,
  isIndexableSearchState,
  searchAlternateUrls,
  searchItemListJsonLd,
  searchPageUrl,
  type BreadcrumbItem,
} from '#/lib/seo'
import { getSearchPageViewData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/search')({
  validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
  loaderDeps: ({ search }) => parseSearchUrl({ ...search, view: undefined }),
  loader: ({ deps }) => getSearchPageViewData({ data: deps }),
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const state: SearchUrlState = loaderData?.state ?? {}
    const query = state.q?.trim() ?? ''
    const category = state.cat
      ? loaderData?.taxonomy.categories.find((item) => item.id === state.cat)
      : undefined
    const categoryLabel = category ? categoryOptionLabel(locale, category) : ''
    const city = state.city
      ? loaderData?.taxonomy.cities.find((item) => item.id === state.city)
      : undefined
    const cityLabel = city?.name?.trim() ?? ''
    const heading = query
      ? locale === 'mk'
        ? `Огласи за „${query}“`
        : `Listings for “${query}”`
      : categoryLabel && cityLabel
        ? `${categoryLabel} · ${cityLabel}`
        : categoryLabel || cityLabel || t(locale, 'search.title')
    const count = loaderData ? formatNumber(loaderData.result.total, locale) : ''
    const title = `${heading}${count ? ` — ${count} ${t(locale, 'search.results')}` : ''} | reklama55`
    const description = searchHeadDescription(locale, { query, categoryLabel, cityLabel })
    const indexable = isIndexableSearchState(state)
    const canonical = searchPageUrl(locale, state)
    return buildPageHead({
      locale,
      title,
      description,
      canonicalUrl: canonical,
      ...(indexable ? { alternates: searchAlternateUrls(state) } : {}),
      card: { kind: 'search' },
      imageAlt: locale === 'mk' ? 'Пребарај огласи на reklama55' : 'Search listings on reklama55',
      robots: indexable ? 'index' : 'noindex-follow',
    })
  },
  component: SearchRoute,
  errorComponent: SearchError,
  notFoundComponent: SearchNotFound,
})

function searchHeadDescription(
  locale: Locale,
  input: { query: string; categoryLabel: string; cityLabel: string },
): string {
  if (input.query) {
    return locale === 'mk'
      ? `Активни огласи за „${input.query}“ на reklama55: најнови понуди, цени и локации низ Македонија.`
      : `Active listings for “${input.query}” on reklama55: the latest offers, prices and locations across North Macedonia.`
  }
  if (input.categoryLabel) {
    return locale === 'mk'
      ? `Активни огласи во категоријата ${input.categoryLabel} на reklama55: најнови понуди, цени и локации низ Македонија.`
      : `Browse active ${input.categoryLabel} listings on reklama55: the latest offers, prices and locations across North Macedonia.`
  }
  if (input.cityLabel) {
    return locale === 'mk'
      ? `Активни огласи во ${input.cityLabel} на reklama55: најнови понуди, цени и локации.`
      : `Browse active listings in ${input.cityLabel} on reklama55: the latest offers, prices and locations.`
  }
  return locale === 'mk'
    ? 'Пребарај огласи по категорија, локација и цена. Промотивните резултати се одвоени од органските.'
    : 'Search listings by category, location and price. Promoted results are kept separate from organic ones.'
}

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
      path: index === categoryPath.length - 1 ? currentUrl : `/${locale}/search?cat=${category.id}`,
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
