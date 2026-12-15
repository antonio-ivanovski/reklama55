import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { HomePage } from '#/features/home/HomePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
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
        ? 'Пребарај автомобили, станови, телефони и илјадници други огласи низ Македонија. Чист интерфејс, чесно означени промоции, брзо на телефон и компјутер.'
        : 'Search cars, apartments, phones and thousands of other listings across North Macedonia. Clean interface, honest promoted labels, fast on mobile and desktop.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
      ],
    }
  },
  component: HomeRoute,
  errorComponent: HomeError,
})

function HomeRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  return <HomePage locale={locale} home={data.home} taxonomy={data.taxonomy} />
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
