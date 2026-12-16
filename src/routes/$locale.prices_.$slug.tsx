import { createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { PriceGuidePage } from '#/features/prices/PriceGuidePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import {
  priceGuideDescription,
  priceGuideHeading,
  priceGuideJsonLd,
  priceGuideTitle,
  resolvePriceGuide,
} from '#/lib/price-guides'
import { getPriceGuidePageData } from '#/server/price-guide.functions'

export const Route = createFileRoute('/$locale/prices_/$slug')({
  loader: async ({ params }) => {
    const seed = resolvePriceGuide(params.slug)
    if (!seed) throw notFound()
    const data = await getPriceGuidePageData({ data: { slug: seed.slug } })
    return { seed, data }
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const seed = loaderData?.seed
    if (!seed) {
      const known = resolvePriceGuide(params.slug)
      return buildFallbackPageHead({
        locale,
        title: known
          ? locale === 'mk'
            ? 'Ценовниот водич моментално не е достапен | reklama55'
            : 'Price guide is unavailable right now | reklama55'
          : locale === 'mk'
            ? 'Ценовниот водич не постои | reklama55'
            : 'Price guide not found | reklama55',
        description:
          locale === 'mk'
            ? 'Провери ја адресата или отвори ја листата на ценовни водичи.'
            : 'Check the address or open the list of price guides.',
        urlPath: `/${locale}/prices/${encodeURIComponent(params.slug)}`,
      })
    }
    const data = loaderData?.data
    const indexable = data !== undefined && data.available && data.stats !== null
    return buildPageHead({
      locale,
      title: priceGuideTitle(locale, seed),
      shareTitle: priceGuideHeading(locale, seed),
      description: priceGuideDescription(locale, seed),
      path: `/prices/${seed.slug}`,
      card: { kind: 'search' },
      imageAlt: priceGuideHeading(locale, seed),
      robots: indexable ? 'index' : 'noindex-follow',
    })
  },
  component: PriceGuideRoute,
  errorComponent: PriceGuideError,
  notFoundComponent: PriceGuideNotFound,
})

function PriceGuideRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const { seed, data } = Route.useLoaderData()
  return (
    <>
      <JsonLd data={priceGuideJsonLd(locale, seed, data.available ? data.activeListings : [])} />
      <PriceGuidePage locale={locale} seed={seed} data={data} />
    </>
  )
}

function PriceGuideError() {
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

function PriceGuideNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="rounded-tag border-ink bg-butter font-display shadow-tag border-2 px-3 py-1.5 text-sm font-extrabold">
        404
      </span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {locale === 'mk' ? 'Овој ценовен водич не постои.' : 'This price guide does not exist.'}
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        {locale === 'mk'
          ? 'Провери ја адресата или отвори ја листата на ценовни водичи.'
          : 'Check the address or open the list of price guides.'}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <a
          href={`/${locale}/prices`}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          {locale === 'mk' ? 'Ценовни водичи' : 'Price guides'}
        </a>
        <a
          href={`/${locale}/search`}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'nav.search')}
        </a>
        <a
          href={`/${locale}`}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-colors"
        >
          <House aria-hidden="true" className="size-4 shrink-0" />
          {t(locale, 'nav.home')}
        </a>
      </div>
    </div>
  )
}
