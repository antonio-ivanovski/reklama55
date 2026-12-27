import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { BrandHubPage } from '#/features/categories/BrandHubPage'
import {
  brandHubFilterApplied,
  brandHubJsonLd,
  brandHubSearchState,
  brandHubVisibleItems,
  buildBrandHubSummary,
  resolveBrandHub,
} from '#/lib/brand-hubs'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { summaryAdsFrom } from '#/lib/page-summary'
import { visibleSearchAds } from '#/lib/seo'
import { getBrandHubData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/b/$slug')({
  loader: async ({ params }) => {
    const seed = resolveBrandHub(params.slug)
    if (!seed) throw notFound()
    const hub = await getBrandHubData({
      data: { cat: seed.categoryId, filterKey: seed.filterKey, value: seed.value },
    })
    if (
      !hub.available ||
      !brandHubFilterApplied(seed, brandHubSearchState(seed), hub.filterSchema)
    ) {
      // Never publish an unfiltered category page under a brand heading.
      throw new Error('Brand hub filter unavailable')
    }
    return { seed, result: hub.result, filterSchema: hub.filterSchema, category: hub.category }
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const seed = loaderData?.seed
    if (!seed) {
      const known = resolveBrandHub(params.slug)
      return buildFallbackPageHead({
        locale,
        title: known
          ? locale === 'mk'
            ? 'Брендот моментално не е достапен | reklama55'
            : 'Brand is unavailable right now | reklama55'
          : locale === 'mk'
            ? 'Брендот не постои | reklama55'
            : 'Brand not found | reklama55',
        description:
          locale === 'mk'
            ? 'Провери ја адресата или пребарај низ сите огласи и избери категорија или бренд од филтрите.'
            : 'Check the address, or search all listings and pick a category or brand from the filters.',
        urlPath: `/${locale}/b/${encodeURIComponent(params.slug)}`,
      })
    }
    const result = loaderData?.result
    const summary = buildBrandHubSummary(locale, seed, {
      total: result?.total,
      ads: result ? summaryAdsFrom(visibleSearchAds(result), 3) : [],
    })
    const indexable = typeof result?.total === 'number' && result.total > 0
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      path: `/b/${seed.slug}`,
      card: { kind: 'brand', slug: seed.slug },
      imageAlt: summary.imageAlt,
      robots: indexable ? 'index' : 'noindex-follow',
    })
  },
  component: BrandHubRoute,
  errorComponent: BrandHubError,
  notFoundComponent: BrandHubNotFound,
})

function BrandHubRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const { seed, result, filterSchema, category } = Route.useLoaderData()
  return (
    <>
      <JsonLd data={brandHubJsonLd(locale, seed, brandHubVisibleItems(result))} />
      <BrandHubPage
        locale={locale}
        seed={seed}
        category={category}
        result={result}
        filterSchema={filterSchema}
      />
    </>
  )
}

function BrandHubError() {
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

function BrandHubNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="text-cobalt text-sm font-semibold">404</span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {locale === 'mk' ? 'Овој бренд нема своја страница.' : 'This brand has no hub page.'}
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        {locale === 'mk'
          ? 'Провери ја адресата или пребарај низ сите огласи и избери категорија или бренд од филтрите.'
          : 'Check the address, or search all listings and pick a category or brand from the filters.'}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'nav.search')}
        </Link>
        <Link
          to="/$locale"
          params={{ locale }}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <House aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'nav.home')}
        </Link>
      </div>
    </div>
  )
}
