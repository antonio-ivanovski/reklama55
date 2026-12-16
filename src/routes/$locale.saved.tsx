import { createFileRoute } from '@tanstack/react-router'

import { RouteErrorPanel } from '#/components/StatePanels'
import { SavedPage, type SavedTab } from '#/features/saved/SavedPage'
import type { Locale, Taxonomy } from '#/lib/domain'
import { isLocale } from '#/lib/i18n'
import { absoluteUrl, canonicalLinks, localizedAlternateUrls, ogLocale } from '#/lib/seo'
import { getTaxonomyData } from '#/server/public.functions'

export interface SavedSearchParams {
  tab?: SavedTab
}

export const EMPTY_SAVED_TAXONOMY: Taxonomy = { categories: [], cities: [] }

/** Loads taxonomy best-effort so the local-first saved page also works offline. */
export async function loadSavedTaxonomy(
  load: () => Promise<{ taxonomy: Taxonomy }>,
): Promise<{ taxonomy: Taxonomy }> {
  try {
    const data = await load()
    const taxonomy = data?.taxonomy
    if (taxonomy && Array.isArray(taxonomy.categories) && Array.isArray(taxonomy.cities)) {
      return { taxonomy }
    }
    return { taxonomy: EMPTY_SAVED_TAXONOMY }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'saved taxonomy load failed; using empty fallback',
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return { taxonomy: EMPTY_SAVED_TAXONOMY }
  }
}

function validateSavedSearch(search: Record<string, unknown>): SavedSearchParams {
  const tab = search.tab
  if (tab === 'searches' || tab === 'collections') return { tab }
  return {}
}

export const Route = createFileRoute('/$locale/saved')({
  validateSearch: (search: Record<string, unknown>): SavedSearchParams =>
    validateSavedSearch(search),
  loader: () => loadSavedTaxonomy(() => getTaxonomyData()),
  head: ({ params }) => {
    const locale: Locale = isLocale(params.locale) ? params.locale : 'mk'
    const title =
      locale === 'mk'
        ? 'Зачувано — огласи, пребарувања и колекции | reklama55'
        : 'Saved — listings, searches and collections | reklama55'
    const description =
      locale === 'mk'
        ? 'Зачувани огласи, зачувани пребарувања и колекции со белешки. Остануваат на уредот, а со најава се синхронизираат и со сметката.'
        : 'Saved listings, saved searches and collections with notes. Kept on your device and synced with your account when signed in.'
    const canonical = absoluteUrl(`/${locale}/saved`)
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'website' },
        { property: 'og:url', content: canonical },
        { property: 'og:locale', content: ogLocale(locale) },
      ],
      links: canonicalLinks(canonical, localizedAlternateUrls('/saved')),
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
