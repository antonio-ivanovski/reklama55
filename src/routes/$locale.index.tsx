import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { HomePage } from '#/features/home/HomePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import {
  absoluteUrl,
  canonicalLinks,
  localizedAlternateUrls,
  ogLocale,
  websiteJsonLd,
} from '#/lib/seo'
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
    const canonical = absoluteUrl(`/${locale}`)
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: canonical },
        { property: 'og:locale', content: ogLocale(locale) },
        { property: 'og:site_name', content: 'reklama55' },
        { name: 'twitter:card', content: 'summary' },
        { name: 'twitter:title', content: title },
        { name: 'twitter:description', content: description },
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls()),
    }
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
