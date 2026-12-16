import { createFileRoute, notFound } from '@tanstack/react-router'

import { PostAdPage } from '#/features/account/PostAdPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { buildFallbackPageHead, buildPageHead } from '#/lib/page-head'
import { loadTaxonomyBestEffort } from '#/server/taxonomy-loader'

export const Route = createFileRoute('/$locale/post_/$adId')({
  loader: async ({ params }) => {
    const id = Number(params.adId)
    if (!Number.isInteger(id) || id <= 0) throw notFound()
    const data = await loadTaxonomyBestEffort('edit ad')
    return { taxonomy: data.taxonomy, adId: id }
  },
  head: ({ loaderData, params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const adId = loaderData?.adId
    if (!adId) {
      return buildFallbackPageHead({
        locale,
        urlPath: `/${locale}/post/${encodeURIComponent(params.adId)}`,
        robots: 'noindex-nofollow',
      })
    }
    const title = locale === 'mk' ? 'Уреди оглас — reklama55' : 'Edit ad — reklama55'
    const description =
      locale === 'mk'
        ? 'Уреди ги деталите и сликите на твојот оглас на Reklama5 преку reklama55.'
        : 'Update the details and photos of your Reklama5 listing through reklama55.'
    return buildPageHead({
      locale,
      title,
      description,
      path: `/post/${adId}`,
      card: { kind: 'edit' },
      robots: 'noindex-nofollow',
    })
  },
  component: EditAdRoute,
})

function EditAdRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  return <PostAdPage locale={locale} taxonomy={data.taxonomy} adId={data.adId} />
}
