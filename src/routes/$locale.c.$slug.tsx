import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { CategoryHubPage } from '#/features/categories/CategoryHubPage'
import {
  categoryHubDescription,
  categoryHubJsonLd,
  categoryHubPath,
  categoryHubTitle,
  resolveCategoryHub,
} from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { getSearchPageData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/c/$slug')({
  loader: async ({ params }) => {
    const category = resolveCategoryHub(params.slug)
    if (!category) throw notFound()
    const data = await getSearchPageData({ data: { cat: category.id } })
    return { category, data }
  },
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const category = loaderData?.category ?? resolveCategoryHub(params.slug)
    if (!category) {
      const missing = locale === 'mk' ? 'Категоријата не постои' : 'Category not found'
      return { meta: [{ title: `reklama55 — ${missing}` }] }
    }
    const title = categoryHubTitle(locale, category, loaderData?.data.result.total)
    const description = categoryHubDescription(locale, category)
    const canonical = absoluteUrl(categoryHubPath(locale, category.slug))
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
      links: canonicalLinks(canonical, localizedAlternateUrls(`/c/${category.slug}`)),
    }
  },
  component: CategoryHubRoute,
  errorComponent: CategoryHubError,
  notFoundComponent: CategoryHubNotFound,
})

function CategoryHubRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const { category, data } = Route.useLoaderData()
  return (
    <>
      <JsonLd data={categoryHubJsonLd(locale, category, data.result)} />
      <CategoryHubPage
        locale={locale}
        category={category}
        result={data.result}
        taxonomy={data.taxonomy}
        state={data.state}
      />
    </>
  )
}

function CategoryHubError() {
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

function CategoryHubNotFound() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="rounded-tag border-ink bg-butter font-display shadow-tag border-2 px-3 py-1.5 text-sm font-extrabold">
        404
      </span>
      <h1 className="text-2xl font-extrabold tracking-[-0.02em]">
        {locale === 'mk'
          ? 'Оваа категорија нема своја страница.'
          : 'This category has no hub page.'}
      </h1>
      <p className="text-muted text-sm leading-relaxed">
        {locale === 'mk'
          ? 'Провери ја адресата или пребарај низ сите огласи и избери категорија од филтрите.'
          : 'Check the address, or search all listings and pick a category from the filters.'}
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
