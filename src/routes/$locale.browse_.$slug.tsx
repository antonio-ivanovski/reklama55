import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, LayoutGrid, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { BrowseLandingPage } from '#/features/browse/BrowseLandingPage'
import {
  browseLandingJsonLd,
  browseLandingVisibleItems,
  buildBrowseSummary,
  isIndexableBrowseLanding,
  resolveBrowseLanding,
} from '#/lib/browse'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { searchCardForState } from '#/lib/og-card'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { summaryAdsFrom } from '#/lib/page-summary'
import { visibleTimelineAds } from '#/lib/search-timeline'
import { getSearchPageViewData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/browse_/$slug')({
  loader: async ({ params }) => {
    const landing = resolveBrowseLanding(params.slug)
    if (!landing) throw notFound()
    const data = await getSearchPageViewData({ data: landing.state })
    return { landing, data }
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const landing = loaderData?.landing
    if (!landing || !loaderData) {
      const known = resolveBrowseLanding(params.slug)
      return buildFallbackPageHead({
        locale,
        title: known
          ? locale === 'mk'
            ? 'Водичот за разгледување моментално не е достапен | reklama55'
            : 'Browse guide is unavailable right now | reklama55'
          : locale === 'mk'
            ? 'Водичот за разгледување не постои | reklama55'
            : 'Browse guide not found | reklama55',
        description:
          locale === 'mk'
            ? 'Провери ја адресата или отвори го именикот за разгледување и избери град или категорија.'
            : 'Check the address, or open the browse directory and pick a city or category.',
        urlPath: `/${locale}/browse/${encodeURIComponent(params.slug)}`,
      })
    }
    const result = loaderData.data.result
    const summary = buildBrowseSummary(locale, landing, {
      total: result.total,
      ads: summaryAdsFrom(visibleTimelineAds(result.timeline), 3),
    })
    const indexable = isIndexableBrowseLanding(result.total)
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      path: `/browse/${landing.slug}`,
      card: searchCardForState(landing.state),
      imageAlt: summary.imageAlt,
      robots: indexable ? 'index' : 'noindex-follow',
    })
  },
  component: BrowseLandingRoute,
  errorComponent: BrowseLandingError,
  notFoundComponent: BrowseLandingNotFound,
})

function BrowseLandingRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const { landing, data } = Route.useLoaderData()
  return (
    <>
      <JsonLd data={browseLandingJsonLd(locale, landing, browseLandingVisibleItems(data.result))} />
      <BrowseLandingPage locale={locale} landing={landing} result={data.result} />
    </>
  )
}

function BrowseLandingError() {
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

function BrowseLandingNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const mk = locale === 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="text-cobalt text-sm font-semibold">404</span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {mk ? 'Овој водич за разгледување не постои.' : 'This browse guide does not exist.'}
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        {mk
          ? 'Провери ја адресата или отвори го именикот и избери град или категорија.'
          : 'Check the address, or open the directory and pick a city or category.'}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Link
          to="/$locale/browse"
          params={{ locale }}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          <LayoutGrid aria-hidden="true" className="size-4 shrink-0" />
          {mk ? 'Отвори го именикот' : 'Open the directory'}
        </Link>
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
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
