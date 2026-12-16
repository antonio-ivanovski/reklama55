import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { BrandHubPage } from '#/features/categories/BrandHubPage'
import {
  brandHubDescription,
  brandHubFilterApplied,
  brandHubJsonLd,
  brandHubPath,
  brandHubSearchState,
  brandHubTitle,
  brandHubVisibleItems,
  resolveBrandHub,
} from '#/lib/brand-hubs'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { getBrandHubData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/b/$slug')({
  loader: async ({ params }) => {
    const seed = resolveBrandHub(params.slug)
    if (!seed) throw notFound()
    const hub = await getBrandHubData({
      data: { cat: seed.categoryId, filterKey: seed.filterKey, value: seed.value },
    })
    if (
      !hub.available ||
      !brandHubFilterApplied(seed, brandHubSearchState(seed), hub.filterSchema)
    ) {
      // Never publish an unfiltered category page under a brand heading.
      throw new Error('Brand hub filter unavailable')
    }
    return { seed, result: hub.result, filterSchema: hub.filterSchema, category: hub.category }
  },
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const seed = loaderData?.seed ?? resolveBrandHub(params.slug)
    if (!seed) {
      const missing = locale === 'mk' ? 'Брендот не постои' : 'Brand not found'
      return { meta: [{ title: `reklama55 — ${missing}` }] }
    }
    const title = brandHubTitle(locale, seed, loaderData?.result.total)
    const description = brandHubDescription(locale, seed)
    const canonical = absoluteUrl(brandHubPath(locale, seed.slug))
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
      links: canonicalLinks(canonical, localizedAlternateUrls(`/b/${seed.slug}`)),
    }
  },
  component: BrandHubRoute,
  errorComponent: BrandHubError,
  notFoundComponent: BrandHubNotFound,
})

function BrandHubRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const { seed, result, filterSchema, category } = Route.useLoaderData()
  return (
    <>
      <JsonLd data={brandHubJsonLd(locale, seed, brandHubVisibleItems(result))} />
      <BrandHubPage
        locale={locale}
        seed={seed}
        category={category}
        result={result}
        filterSchema={filterSchema}
      />
    </>
  )
}

function BrandHubError() {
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

function BrandHubNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="rounded-tag border-ink bg-butter font-display shadow-tag border-2 px-3 py-1.5 text-sm font-extrabold">
        404
      </span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {locale === 'mk' ? 'Овој бренд нема своја страница.' : 'This brand has no hub page.'}
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        {locale === 'mk'
          ? 'Провери ја адресата или пребарај низ сите огласи и избери категорија или бренд од филтрите.'
          : 'Check the address, or search all listings and pick a category or brand from the filters.'}
      </p>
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
