import { Link, createFileRoute, notFound } from '@tanstack/react-router'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { AdPage } from '#/features/ads/AdPage'
import type { Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import { isLocale, t } from '#/lib/i18n'
import {
  absoluteUrl,
  adBreadcrumbJsonLd,
  adJsonLd,
  canonicalLinks,
  localizedAlternateUrls,
  ogLocale,
} from '#/lib/seo'
import { stripHtml, toExcerpt } from '#/lib/text'
import { getAdPageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/ad/$adId')({
  loader: async ({ params }) => {
    const id = Number(params.adId)
    if (!Number.isInteger(id) || id <= 0) throw notFound()
    const data = await getAdPageData({ data: { id } })
    if (!data.ad) throw notFound()
    return { ad: data.ad, similar: data.similar, categoryPath: data.categoryPath }
  },
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const ad = loaderData?.ad
    if (!ad) {
      return { meta: [{ title: `reklama55 — ${t(locale, 'ad.notFound.title')}` }] }
    }
    const price = formatPrice(ad.price, locale)
    const location = ad.locationText ? ` · ${ad.locationText}` : ''
    const title = `${ad.title} — ${price}${location} | reklama55`
    const description = toExcerpt(stripHtml(ad.description), 160) ?? title
    const canonical = absoluteUrl(`/${locale}/ad/${ad.id}`)
    const meta: Array<Record<string, string>> = [
      { title },
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: 'product' },
      { property: 'og:url', content: canonical },
      { property: 'og:locale', content: ogLocale(locale) },
      { property: 'og:site_name', content: 'reklama55' },
      { name: 'twitter:card', content: ad.imageUrl ? 'summary_large_image' : 'summary' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
    ]
    if (ad.imageUrl) {
      const image = absoluteUrl(ad.imageUrl)
      meta.push({ property: 'og:image', content: image })
      meta.push({ name: 'twitter:image', content: image })
    }
    return {
      meta,
      links: canonicalLinks(canonical, localizedAlternateUrls(`/ad/${ad.id}`)),
    }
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
  if (!ad) return null
  return (
    <>
      <JsonLd data={[adJsonLd(locale, ad), adBreadcrumbJsonLd(locale, ad)]} />
      <AdPage locale={locale} ad={ad} similar={data.similar} categoryPath={data.categoryPath} />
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
