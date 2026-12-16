import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { PriceGuideIndexPage } from '#/features/prices/PriceGuideIndexPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'
import {
  priceGuideIndexDescription,
  priceGuideIndexHeading,
  priceGuideIndexJsonLd,
  priceGuideIndexTitle,
} from '#/lib/price-guides'

export const Route = createFileRoute('/$locale/prices')({
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    return buildPageHead({
      locale,
      title: priceGuideIndexTitle(locale),
      shareTitle: priceGuideIndexHeading(locale),
      description: priceGuideIndexDescription(locale),
      path: '/prices',
      card: { kind: 'search' },
      imageAlt: priceGuideIndexHeading(locale),
      robots: 'index',
    })
  },
  component: PriceGuidesIndexRoute,
})

function PriceGuidesIndexRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <>
      <JsonLd data={priceGuideIndexJsonLd(locale)} />
      <PriceGuideIndexPage locale={locale} />
    </>
  )
}
