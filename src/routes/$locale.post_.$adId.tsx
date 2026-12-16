import { createFileRoute, notFound } from '@tanstack/react-router'

import { PostAdPage } from '#/features/account/PostAdPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { loadTaxonomyBestEffort } from '#/server/taxonomy-loader'

export const Route = createFileRoute('/$locale/post_/$adId')({
  loader: async ({ params }) => {
    const id = Number(params.adId)
    if (!Number.isInteger(id) || id <= 0) throw notFound()
    const data = await loadTaxonomyBestEffort('edit ad')
    return { taxonomy: data.taxonomy, adId: id }
  },
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title = locale === 'mk' ? 'Уреди оглас — reklama55' : 'Edit ad — reklama55'
    const description =
      locale === 'mk'
        ? 'Уреди ги деталите и сликите на твојот оглас на Reklama5 преку reklama55.'
        : 'Update the details and photos of your Reklama5 listing through reklama55.'
    const canonical = absoluteUrl(`/${locale}/post/${params.adId}`)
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
      links: canonicalLinks(canonical, localizedAlternateUrls(`/post/${params.adId}`)),
    }
  },
  component: EditAdRoute,
})

function EditAdRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  return <PostAdPage locale={locale} taxonomy={data.taxonomy} adId={data.adId} />
}
