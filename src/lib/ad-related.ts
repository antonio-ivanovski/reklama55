import { extractAdBrandModel } from './ad-spec-attributes'
import { BRAND_HUBS, type BrandHubSeed } from './brand-hubs'
import { curatedCategoryTitle, getCuratedCategory } from './catalog'
import type { AdDetail, Category, Locale } from './domain'
import { t } from './i18n'
import {
  findPriceGuideForComparable,
  foldPriceGuideText,
  priceGuideHeading,
  priceGuideIndexHeading,
  priceGuideIndexPath,
  priceGuidePath,
  type PriceGuideSeed,
} from './price-guides'
import { buildSearchQueryString } from './search-params'

export type AdRelatedLinkKind = 'category' | 'brand' | 'guide' | 'guides'

export interface AdRelatedLink {
  key: string
  kind: AdRelatedLinkKind
  href: string
  label: string
  hint: string
  categoryId?: number
  brandName?: string
}

type RelatedAd = Pick<AdDetail, 'categoryId' | 'categoryName' | 'categoryText' | 'specs'>

function brandHubMatchNames(hub: BrandHubSeed): Set<string> {
  return new Set(
    [hub.displayName, hub.brandLabel, hub.value, ...hub.aliases]
      .map(foldPriceGuideText)
      .filter(Boolean),
  )
}

const BRAND_HUB_NAMES = new Map(
  BRAND_HUBS.map((hub) => [hub.slug, brandHubMatchNames(hub)] as const),
)

function matchBrandHub(
  brand: string | undefined,
  categoryIds: ReadonlySet<number>,
): BrandHubSeed | null {
  if (!brand) return null
  const folded = foldPriceGuideText(brand)
  if (!folded) return null
  const eligible =
    categoryIds.size > 0 ? BRAND_HUBS.filter((hub) => categoryIds.has(hub.categoryId)) : BRAND_HUBS
  const matches = eligible.filter((hub) => BRAND_HUB_NAMES.get(hub.slug)?.has(folded) === true)
  return matches.length === 1 ? (matches[0] ?? null) : null
}

function matchGuide(brand: string | undefined, model: string | undefined): PriceGuideSeed | null {
  if (!brand || !model) return null
  return findPriceGuideForComparable({ brand, model })
}

/**
 * Builds a bounded, server-renderable set of related navigation links for an
 * ad detail page from existing curated category hubs, verified brand hubs and
 * curated price guides. It performs no upstream calls and never infers a brand
 * or model from the title or description.
 */
export function buildAdRelatedLinks(
  locale: Locale,
  ad: RelatedAd,
  categoryPath: readonly Category[] = [],
): AdRelatedLink[] {
  const mk = locale === 'mk'
  const links: AdRelatedLink[] = []
  const seen = new Set<string>()
  const push = (link: AdRelatedLink) => {
    if (seen.has(link.href)) return
    seen.add(link.href)
    links.push(link)
  }

  const categoryIds = new Set<number>()
  if (ad.categoryId != null && ad.categoryId > 0) categoryIds.add(ad.categoryId)
  for (const category of categoryPath) {
    if (category.id > 0) categoryIds.add(category.id)
  }

  const curatedCrumb = categoryPath.find((category) => getCuratedCategory(category.id))
  const curatedTopId =
    curatedCrumb?.id ??
    (ad.categoryId != null && getCuratedCategory(ad.categoryId) ? ad.categoryId : null)
  const leafId =
    ad.categoryId != null && ad.categoryId > 0 ? ad.categoryId : (categoryPath.at(-1)?.id ?? null)

  const categoryId = curatedTopId ?? leafId
  if (categoryId != null) {
    const curated = getCuratedCategory(categoryId)
    const label =
      (curated ? curatedCategoryTitle(curated, locale) : null) ??
      ad.categoryName?.trim() ??
      ad.categoryText?.trim() ??
      t(locale, 'nav.search')
    const href = curated
      ? `/${locale}/c/${curated.slug}`
      : `/${locale}/search${buildSearchQueryString({ cat: categoryId })}`
    push({
      key: 'category',
      kind: 'category',
      href,
      label,
      hint: mk
        ? 'Разгледај ги сите огласи во категоријата'
        : 'Browse all listings in this category',
      categoryId,
    })
  }

  const identity = extractAdBrandModel(ad.specs)
  const brandHub = matchBrandHub(identity.brand, categoryIds)
  if (brandHub) {
    push({
      key: 'brand',
      kind: 'brand',
      href: `/${locale}/b/${brandHub.slug}`,
      label: brandHub.displayName,
      hint: mk ? 'Сите активни огласи за брендот' : 'All active listings for this brand',
      brandName: brandHub.displayName,
    })
  }

  const isCarListing = categoryIds.has(24)
  const guide = isCarListing ? matchGuide(identity.brand, identity.model) : null
  if (guide) {
    push({
      key: 'guide',
      kind: 'guide',
      href: priceGuidePath(locale, guide.slug),
      label: priceGuideHeading(locale, guide),
      hint: mk
        ? 'Проценети цени по години и совети за купување'
        : 'Estimated prices by year and buying guidance',
    })
  }

  if (isCarListing) {
    push({
      key: 'guides',
      kind: 'guides',
      href: priceGuideIndexPath(locale),
      label: priceGuideIndexHeading(locale),
      hint: mk ? 'Проценети цени по модел и години' : 'Estimated prices by model and year',
    })
  }

  return links
}
