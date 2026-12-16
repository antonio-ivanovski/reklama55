import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { HomePage } from '#/features/home/HomePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'
import { buildHomeSummary, homeSummaryInputFrom } from '#/lib/page-summary'
import { websiteJsonLd } from '#/lib/seo'
import { getHomePageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/')({
  loader: () => getHomePageData(),
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const summary = buildHomeSummary(locale, homeSummaryInputFrom(loaderData?.home))
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      path: '',
      card: { kind: 'home' },
      imageAlt: summary.imageAlt,
    })
  },
  component: HomeRoute,
  errorComponent: HomeError,
})

function HomeRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  return (
    <>
      <JsonLd data={websiteJsonLd(locale)} />
      <HomePage locale={locale} home={data.home} taxonomy={data.taxonomy} />
    </>
  )
}

function HomeError() {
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
