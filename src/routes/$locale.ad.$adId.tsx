import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute, notFound } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { AdPage } from '#/features/ads/AdPage'
import type { AdSummary, Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import { isLocale, t } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { adBreadcrumbJsonLd, adJsonLd } from '#/lib/seo'
import { stripHtml, toExcerpt, toPlainLine } from '#/lib/text'
import { getAdPageData, getSimilarAdsData } from '#/server/public.functions'

const EMPTY_SIMILAR: AdSummary[] = []
const SIMILAR_STALE_TIME_MS = 5 * 60_000

export const Route = createFileRoute('/$locale/ad/$adId')({
  loader: async ({ params }) => {
    const id = Number(params.adId)
    if (!Number.isInteger(id) || id <= 0) throw notFound()
    const data = await getAdPageData({ data: { id } })
    if (!data.ad) throw notFound()
    return { ad: data.ad, categoryPath: data.categoryPath }
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const ad = loaderData?.ad
    if (!ad) {
      return buildFallbackPageHead({
        locale,
        title: locale === 'mk' ? 'Огласот не постои | reklama55' : 'Listing not found | reklama55',
        description: t(locale, 'ad.notFound.body'),
        urlPath: `/${locale}/ad/${encodeURIComponent(params.adId)}`,
      })
    }
    const listingTitle = toPlainLine(ad.title) || t(locale, 'nav.search')
    const price = formatPrice(ad.price, locale)
    const location = ad.locationText ? toPlainLine(ad.locationText) : ''
    const title = `${listingTitle} — ${price}${location ? ` · ${location}` : ''} | reklama55`
    const shareTitle = `${listingTitle} — ${price}`
    const description = toExcerpt(stripHtml(ad.description), 160) ?? shareTitle
    const product =
      ad.price.kind === 'fixed' &&
      ad.price.amount !== null &&
      Number.isFinite(ad.price.amount) &&
      (ad.price.currency === 'EUR' || ad.price.currency === 'MKD' || ad.price.currency === 'USD')
        ? { amount: ad.price.amount, currency: ad.price.currency }
        : undefined
    return buildPageHead({
      locale,
      title,
      description,
      shareTitle,
      path: `/ad/${ad.id}`,
      card: { kind: 'ad', id: ad.id },
      ogType: 'product',
      ...(product ? { product } : {}),
    })
  },
  component: AdRoute,
  errorComponent: AdError,
  notFoundComponent: AdNotFound,
})

function AdRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const ad = data.ad
  const adId = ad?.id ?? null
  const similarQuery = useQuery({
    queryKey: ['ad-similar', adId],
    queryFn: async () => {
      if (adId === null) return { items: [] }
      return await getSimilarAdsData({ data: { id: adId } })
    },
    enabled: adId !== null,
    staleTime: SIMILAR_STALE_TIME_MS,
  })
  if (!ad) return null
  return (
    <>
      <JsonLd data={[adJsonLd(locale, ad), adBreadcrumbJsonLd(locale, ad)]} />
      <AdPage
        locale={locale}
        ad={ad}
        similar={similarQuery.data?.items ?? EMPTY_SIMILAR}
        categoryPath={data.categoryPath}
      />
    </>
  )
}

function AdError() {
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

function AdNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="rounded-tag border-ink bg-butter font-display shadow-tag border-2 px-3 py-1.5 text-sm font-extrabold">
        404
      </span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {t(locale, 'ad.notFound.title')}
      </h1>
      <p className="text-muted text-sm leading-relaxed">{t(locale, 'ad.notFound.body')}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Link
          to="/$locale/search"
          params={{ locale }}
          search={{}}
          className="bg-cobalt text-surface hover:bg-cobalt-deep inline-flex h-11 items-center rounded-full px-5 text-sm font-extrabold transition-colors"
        >
          {t(locale, 'nav.search')}
        </Link>
        <Link
          to="/$locale"
          params={{ locale }}
          className="border-line bg-surface text-ink hover:border-ink inline-flex h-11 items-center rounded-full border px-5 text-sm font-bold transition-colors"
        >
          {t(locale, 'nav.home')}
        </Link>
      </div>
    </div>
  )
}
