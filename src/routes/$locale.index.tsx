import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { HomePage } from '#/features/home/HomePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'
import { websiteJsonLd } from '#/lib/seo'
import { getHomePageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/')({
  loader: () => getHomePageData(),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk'
        ? 'reklama55 — огласи низ Македонија: возила, недвижности и техника'
        : 'reklama55 — classifieds across North Macedonia: vehicles, property and tech'
    const description =
      locale === 'mk'
        ? 'Независен, некомерцијален експеримент: пребарај автомобили, станови, телефони и други огласи низ Македонија преку чист интерфејс со јасно означени промоции.'
        : 'Independent, non-commercial experiment: search cars, apartments, phones and other listings across North Macedonia through a clean interface with clearly labelled promotions.'
    return buildPageHead({
      locale,
      title,
      description,
      path: '',
      card: { kind: 'home' },
      imageAlt:
        locale === 'mk'
          ? 'reklama55 — огласи низ Македонија'
          : 'reklama55 — classifieds across North Macedonia',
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
