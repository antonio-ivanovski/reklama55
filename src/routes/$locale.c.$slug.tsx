import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { House, Search } from 'lucide-react'

import { JsonLd } from '#/components/JsonLd'
import { RouteErrorPanel } from '#/components/StatePanels'
import { CategoryHubPage } from '#/features/categories/CategoryHubPage'
import { buildCategoryHubSummary, categoryHubJsonLd, resolveCategoryHub } from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import { isLocale, t } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { summaryAdsFrom } from '#/lib/page-summary'
import { visibleSearchAds } from '#/lib/seo'
import { getCategoryHubData } from '#/server/public.functions'

export const Route = createFileRoute('/$locale/c/$slug')({
  loader: async ({ params }) => {
    const category = resolveCategoryHub(params.slug)
    if (!category) throw notFound()
    const data = await getCategoryHubData({ data: { cat: category.id } })
    return { category, data }
  },
  preload: false,
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const category = loaderData?.category
    if (!category) {
      const known = resolveCategoryHub(params.slug)
      return buildFallbackPageHead({
        locale,
        title: known
          ? locale === 'mk'
            ? 'Категоријата моментално не е достапна | reklama55'
            : 'Category is unavailable right now | reklama55'
          : locale === 'mk'
            ? 'Категоријата не постои | reklama55'
            : 'Category not found | reklama55',
        description:
          locale === 'mk'
            ? 'Провери ја адресата или пребарај низ сите огласи и избери категорија од филтрите.'
            : 'Check the address, or search all listings and pick a category from the filters.',
        urlPath: `/${locale}/c/${encodeURIComponent(params.slug)}`,
      })
    }
    const result = loaderData?.data.result
    const summary = buildCategoryHubSummary(locale, category, {
      total: result?.total,
      ads: result ? summaryAdsFrom(visibleSearchAds(result), 3) : [],
    })
    const indexable = typeof result?.total === 'number' && result.total > 0
    return buildPageHead({
      locale,
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      path: `/c/${category.slug}`,
      card: { kind: 'category', slug: category.slug },
      imageAlt: summary.imageAlt,
      robots: indexable ? 'index' : 'noindex-follow',
    })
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
      <span className="text-cobalt text-sm font-semibold">404</span>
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
