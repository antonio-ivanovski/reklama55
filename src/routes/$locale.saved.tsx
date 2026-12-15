import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { SavedPage, type SavedTab } from '#/features/saved/SavedPage'
import type { Locale } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { getTaxonomyData } from '#/server/public.functions'

export interface SavedSearchParams {
  tab?: SavedTab
}

function validateSavedSearch(search: Record<string, unknown>): SavedSearchParams {
  const tab = search.tab
  if (tab === 'searches' || tab === 'collections') return { tab }
  return {}
}

export const Route = createFileRoute('/$locale/saved')({
  validateSearch: (search: Record<string, unknown>): SavedSearchParams =>
    validateSavedSearch(search),
  loader: () => getTaxonomyData(),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk'
        ? 'Зачувано — огласи, пребарувања и колекции | reklama55'
        : 'Saved — listings, searches and collections | reklama55'
    const description =
      locale === 'mk'
        ? 'Зачувани огласи, зачувани пребарувања и колекции со белешки. Сè останува само на твојот уред.'
        : 'Saved listings, saved searches and collections with notes. Everything stays on your device only.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
      ],
    }
  },
  component: SavedRoute,
  errorComponent: SavedError,
})

function SavedRoute() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  return <SavedPage locale={locale} taxonomy={data.taxonomy} tab={search.tab ?? 'ads'} />
}

function SavedError() {
  const raw = Route.useParams().locale
  const locale: Locale = isLocale(raw) ? raw : 'mk'
  return (
    <RouteErrorPanel
      locale={locale}
      title={
        locale === 'mk' ? 'Зачуваното не може да се вчита.' : 'Saved items could not be loaded.'
      }
      body={
        locale === 'mk'
          ? 'Проблемот е на страницата. Пробај повторно за момент.'
          : 'Something went wrong on this page. Try again in a moment.'
      }
    />
  )
}
