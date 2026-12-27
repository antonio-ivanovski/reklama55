import { createFileRoute } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { BrowseIndexPage } from '#/features/browse/BrowseIndexPage'
import {
  browseIndexDescription,
  browseIndexHeading,
  browseIndexJsonLd,
  browseIndexTitle,
} from '#/lib/browse'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildPageHead } from '#/lib/page-head'

export const Route = createFileRoute('/$locale/browse')({
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    return buildPageHead({
      locale,
      title: browseIndexTitle(locale),
      shareTitle: browseIndexHeading(locale),
      description: browseIndexDescription(locale),
      path: '/browse',
      card: { kind: 'search' },
      imageAlt: browseIndexHeading(locale),
      robots: 'index',
    })
  },
  component: BrowseIndexRoute,
})

function BrowseIndexRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <>
      <JsonLd data={browseIndexJsonLd(locale)} />
      <BrowseIndexPage locale={locale} />
    </>
  )
}
