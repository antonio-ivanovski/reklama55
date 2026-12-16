import { createFileRoute } from '@tanstack/react-router'

import { PostAdPage } from '#/features/account/PostAdPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { loadTaxonomyBestEffort } from '#/server/taxonomy-loader'

export interface PostAdSearchParams {
  cat?: number
}

function validatePostSearch(search: Record<string, unknown>): PostAdSearchParams {
  if (typeof search.cat === 'number' && Number.isInteger(search.cat) && search.cat > 0) {
    return { cat: search.cat }
  }
  if (typeof search.cat === 'string' && /^[1-9]\d{0,9}$/.test(search.cat)) {
    return { cat: Number(search.cat) }
  }
  return {}
}

export const Route = createFileRoute('/$locale/post')({
  validateSearch: (search: Record<string, unknown>): PostAdSearchParams =>
    validatePostSearch(search),
  loader: () => loadTaxonomyBestEffort('post ad'),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title = locale === 'mk' ? 'Објави оглас — reklama55' : 'Post an ad — reklama55'
    const description =
      locale === 'mk'
        ? 'Објави оглас на Reklama5 преку reklama55: избери категорија, пополни детали, прикачи слики и прегледај пред објавување.'
        : 'Post a Reklama5 listing through reklama55: pick a category, fill in details, upload photos and review before publishing.'
    const canonical = absoluteUrl(`/${locale}/post`)
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: canonical },
        { property: 'og:locale', content: ogLocale(locale) },
        { name: 'robots', content: 'noindex, nofollow' },
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls('/post')),
    }
  },
  component: PostAdRoute,
})

function PostAdRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  return (
    <PostAdPage
      locale={locale}
      taxonomy={data.taxonomy}
      {...(search.cat != null ? { initialCategoryId: search.cat } : {})}
    />
  )
}
