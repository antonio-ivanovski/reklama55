import type { BrandHubSeed } from '#/lib/brand-hubs'
import { brandHubFilterApplied, brandHubSearchState, buildBrandHubSummary } from '#/lib/brand-hubs'
import type { CuratedCategory } from '#/lib/category-hubs'
import { buildCategoryHubSummary } from '#/lib/category-hubs'
import type { Locale } from '#/lib/domain'
import {
  buildHomeSummary,
  buildSearchSummary,
  buildSellerProfileSummary,
  homeSummaryInputFrom,
  summaryAdsFrom,
  type SummaryCardModel,
} from '#/lib/page-summary'
import { searchStateToParams, type SearchUrlState } from '#/lib/search-params'
import { visibleSearchAds } from '#/lib/seo'
import { getBrandHubSearchData, getCategoryHubSearchData } from '#/server/services/ads.server'
import { getHomeData } from '#/server/services/home.server'
import { prepareSearchCriteria, searchAds } from '#/server/services/search.server'
import { getSellerProfile } from '#/server/services/sellers.server'

const PREVIEW_ADS = 3

/** Loads the live search summary used for the dynamic search OG card. */
export async function loadSearchCardModel(
  state: SearchUrlState,
  locale: Locale,
): Promise<SummaryCardModel> {
  const prepared = await prepareSearchCriteria(state)
  const result = await searchAds(searchStateToParams(prepared.state))
  return buildSearchSummary(locale, {
    state: prepared.state,
    taxonomy: prepared.taxonomy,
    filterSchema: prepared.filterSchema,
    total: result.total,
    ads: summaryAdsFrom(visibleSearchAds(result), PREVIEW_ADS),
  }).card
}

export async function loadHomeCardModel(locale: Locale): Promise<SummaryCardModel> {
  const home = await getHomeData()
  return buildHomeSummary(locale, homeSummaryInputFrom(home)).card
}

export async function loadCategoryCardModel(
  category: CuratedCategory,
  locale: Locale,
): Promise<SummaryCardModel> {
  const hub = await getCategoryHubSearchData(category.id)
  return buildCategoryHubSummary(locale, category, {
    total: hub.result.total,
    ads: summaryAdsFrom(visibleSearchAds(hub.result), PREVIEW_ADS),
  }).card
}

export async function loadSellerCardModel(
  sellerId: number,
  locale: Locale,
): Promise<SummaryCardModel | null> {
  const profile = await getSellerProfile(sellerId)
  if (!profile || profile.ads.length === 0) return null
  return buildSellerProfileSummary(locale, profile).card
}

export async function loadBrandCardModel(
  brand: BrandHubSeed,
  locale: Locale,
): Promise<SummaryCardModel | null> {
  const hub = await getBrandHubSearchData({
    cat: brand.categoryId,
    filterKey: brand.filterKey,
    value: brand.value,
  })
  if (
    !hub.available ||
    !brandHubFilterApplied(brand, brandHubSearchState(brand), hub.filterSchema)
  ) {
    return null
  }
  return buildBrandHubSummary(locale, brand, {
    total: hub.result.total,
    ads: summaryAdsFrom(visibleSearchAds(hub.result), PREVIEW_ADS),
  }).card
}
