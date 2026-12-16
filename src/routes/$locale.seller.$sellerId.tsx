import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { RouteErrorPanel } from '#/components/StatePanels'
import { SellerProfilePage } from '#/features/sellers/SellerProfilePage'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { buildSellerProfileSummary } from '#/lib/page-summary'
import { getSellerProfilePageData } from '#/server/public.functions'

const SELLER_ID_PATTERN = /^[1-9][0-9]{0,9}$/
const MAX_SELLER_ID = 2_147_483_647

function parseSellerId(raw: string): number | null {
  if (!SELLER_ID_PATTERN.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id <= MAX_SELLER_ID ? id : null
}

export const Route = createFileRoute('/$locale/seller/$sellerId')({
  loader: async ({ params }) => {
    const id = parseSellerId(params.sellerId)
    if (id === null) throw notFound()
    const data = await getSellerProfilePageData({ data: { id } })
    if (!data) throw notFound()
    return data
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    if (!loaderData) {
      return buildFallbackPageHead({
        locale,
        title:
          locale === 'mk' ? 'Продавачот не постои | reklama55' : 'Seller not found | reklama55',
        description: t(locale, 'seller.notFound.body'),
        urlPath: `/${locale}/seller/${encodeURIComponent(params.sellerId)}`,
      })
    }
    const summary = buildSellerProfileSummary(locale, {
      ...loaderData.profile,
      ads: loaderData.ads,
      totalAds: loaderData.totalAds,
    })
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      imageAlt: summary.imageAlt,
      path: `/seller/${loaderData.profile.id}`,
      card: { kind: 'seller', id: loaderData.profile.id },
      robots: 'noindex-follow',
    })
  },
  component: SellerRoute,
  errorComponent: SellerError,
  notFoundComponent: SellerNotFound,
})

function SellerRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  return <SellerProfilePage key={data.profile.id} locale={locale} data={data} />
}

function SellerError() {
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

function SellerNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="rounded-tag border-ink bg-butter font-display shadow-tag border-2 px-3 py-1.5 text-sm font-extrabold">
        404
      </span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {t(locale, 'seller.notFound.title')}
      </h1>
      <p className="text-muted text-sm leading-relaxed">{t(locale, 'seller.notFound.body')}</p>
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
