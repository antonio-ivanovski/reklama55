import {
  CURATED_CATEGORIES,
  curatedCategoryTitle,
  getCuratedCategory,
  getCuratedCategoryBySlug,
  type CuratedCategory,
} from './catalog'
import type { Locale } from './domain'
import { formatNumber } from './format'
import { localeTag, t } from './i18n'
import {
  SITE_URL,
  absoluteUrl,
  breadcrumbJsonLd,
  searchItemListJsonLd,
  visibleSearchAds,
  type BreadcrumbItem,
  type JsonLdNode,
  type VisibleSearchSource,
} from './seo'

export type { CuratedCategory } from './catalog'

/** Locales that category hubs are published in. */
const HUB_LOCALES: readonly Locale[] = ['mk', 'en']

export interface CategoryHubPathEntry {
  id: number
  slug: string
  locale: Locale
  path: string
  title: string
}

export interface CategoryHubPair {
  id: number
  slug: string
  mk: string
  en: string
}

/** Canonical path for a curated category hub in one locale. */
export function categoryHubPath(locale: Locale, slug: string): string {
  return `/${locale}/c/${slug}`
}

/** Hub slug for a category id, or null when the category has no curated hub. */
export function getCategoryHubSlug(id: number | null | undefined): string | null {
  return getCuratedCategory(id)?.slug ?? null
}

/** Resolves a URL slug (case-insensitive, trimmed) to a curated category. */
export function resolveCategoryHub(slug: string | null | undefined): CuratedCategory | null {
  if (!slug) return null
  return getCuratedCategoryBySlug(slug.trim().toLowerCase())
}

/**
 * Every locale variant of every curated hub, in catalogue order. Used by the
 * sitemap and tests so hub URLs stay in sync with `CURATED_CATEGORIES`.
 */
export function listCategoryHubPaths(
  categories: readonly CuratedCategory[] = CURATED_CATEGORIES,
): CategoryHubPathEntry[] {
  return categories.flatMap((category) =>
    HUB_LOCALES.map((locale) => ({
      id: category.id,
      slug: category.slug,
      locale,
      path: categoryHubPath(locale, category.slug),
      title: curatedCategoryTitle(category, locale),
    })),
  )
}

/** Locale pairs for hreflang/sitemap entries: one per curated hub. */
export function listCategoryHubPairs(
  categories: readonly CuratedCategory[] = CURATED_CATEGORIES,
): CategoryHubPair[] {
  return categories.map((category) => ({
    id: category.id,
    slug: category.slug,
    mk: categoryHubPath('mk', category.slug),
    en: categoryHubPath('en', category.slug),
  }))
}

export function categoryHubDescription(locale: Locale, category: CuratedCategory): string {
  const title = curatedCategoryTitle(category, locale)
  return locale === 'mk'
    ? `Активни огласи во категоријата ${title} на reklama55: најнови понуди, цени и локации низ Македонија.`
    : `Browse active ${title} listings on reklama55: the latest offers, prices and locations across North Macedonia.`
}

export function categoryHubTitle(
  locale: Locale,
  category: CuratedCategory,
  total?: number | null,
): string {
  const title = curatedCategoryTitle(category, locale)
  const count = typeof total === 'number' ? formatNumber(total, locale) : ''
  return `${title}${count ? ` — ${count} ${t(locale, 'search.results')}` : ''} | reklama55`
}

export function categoryHubBreadcrumbItems(
  locale: Locale,
  category: CuratedCategory,
): BreadcrumbItem[] {
  return [
    { name: t(locale, 'nav.home'), path: `/${locale}` },
    { name: t(locale, 'nav.search'), path: `/${locale}/search` },
    {
      name: curatedCategoryTitle(category, locale),
      path: categoryHubPath(locale, category.slug),
    },
  ]
}

function withoutContext(node: JsonLdNode): JsonLdNode {
  const clone: JsonLdNode = { ...node }
  delete clone['@context']
  return clone
}

/**
 * Structured data for a category hub: a breadcrumb trail plus a
 * CollectionPage whose mainEntity is the truthful list of visible ads.
 * Only real data from the search result is emitted.
 */
export function categoryHubJsonLd(
  locale: Locale,
  category: CuratedCategory,
  result: VisibleSearchSource,
): JsonLdNode[] {
  const title = curatedCategoryTitle(category, locale)
  const description = categoryHubDescription(locale, category)
  const url = absoluteUrl(categoryHubPath(locale, category.slug))
  const collection: JsonLdNode = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#collection`,
    name: title,
    description,
    url,
    inLanguage: localeTag(locale),
    isPartOf: {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'reklama55',
      url: SITE_URL,
    },
    mainEntity: withoutContext(searchItemListJsonLd(locale, { items: visibleSearchAds(result) })),
  }
  return [breadcrumbJsonLd(categoryHubBreadcrumbItems(locale, category)), collection]
}
