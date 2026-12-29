import { listBrandHubPairs } from '#/lib/brand-hubs'
import { browseSitemapPairs } from '#/lib/browse'
import { listCategoryHubPairs } from '#/lib/category-hubs'
import { listPriceGuidePairs } from '#/lib/price-guides'

import { SITE_URL } from './meta'
import { normalizeSiteOrigin } from './origin'

const PAGE_SUFFIXES = ['', '/search', '/agent'] as const

/** Hard cap for public ad ids rendered in `/sitemap-ads.xml`. */
export const SITEMAP_LISTING_MAX_IDS = 2_000

export interface PathPair {
  mk: string
  en: string
}

export interface StaticSitemapOptions {
  /** Canonical static paths observed as `noindex` recently; their whole pair is omitted. */
  suppressedPaths?: ReadonlySet<string> | readonly string[]
}

export interface SitemapIndexOptions {
  /** Include `/sitemap-ads.xml` only when the bounded listing observation set is non-empty. */
  includeAds?: boolean
  /** Include `/sitemap-sellers.xml` only when opted-in seller snapshots exist. */
  includeSellers?: boolean
}

export interface SellerSitemapGroup {
  sellerId: number
  adIds: number[]
}

/** Hard cap for ad URLs rendered in `/sitemap-sellers.xml`. */
export const SITEMAP_SELLER_MAX_AD_IDS = 10_000

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function absoluteUrl(origin: string, path: string): string {
  return escapeXml(`${origin}${path}`)
}

function collectStaticSitemapPairs(): PathPair[] {
  const pairs: PathPair[] = []
  const seen = new Set<string>()
  const add = (candidate: PathPair): void => {
    if (seen.has(candidate.mk) || seen.has(candidate.en)) return
    seen.add(candidate.mk)
    seen.add(candidate.en)
    pairs.push({ mk: candidate.mk, en: candidate.en })
  }

  for (const suffix of PAGE_SUFFIXES) {
    add({ mk: `/mk${suffix}`, en: `/en${suffix}` })
  }
  for (const hub of listCategoryHubPairs()) add(hub)
  for (const hub of listBrandHubPairs()) add(hub)
  for (const guide of listPriceGuidePairs()) add(guide)
  for (const pair of browseSitemapPairs()) add(pair)
  return pairs
}

// Deliberately static: deriving these pairs never triggers live upstream
// taxonomy loads. The old key subcategory `?cat=` searches are gone: they are
// redirected to category/browse landings by the route layer.
const STATIC_SITEMAP_PAIRS: readonly PathPair[] = collectStaticSitemapPairs()
const KNOWN_STATIC_SITEMAP_PATHS: ReadonlySet<string> = new Set(
  STATIC_SITEMAP_PAIRS.flatMap((pair) => [pair.mk, pair.en]),
)
const NOINDEX_OBSERVABLE_PATH = /^\/(?:mk|en)\/(?:c|b|prices|browse)\/[^/?#]+$/

/** All statically known sitemap pairs before noindex suppression and dedupe-safe. */
export function listStaticSitemapPairs(options: StaticSitemapOptions = {}): PathPair[] {
  const suppressed = options.suppressedPaths
  if (!suppressed) return STATIC_SITEMAP_PAIRS.map((pair) => ({ ...pair }))
  const suppressedSet = suppressed instanceof Set ? suppressed : new Set(suppressed)
  return STATIC_SITEMAP_PAIRS.filter(
    (pair) => !suppressedSet.has(pair.mk) && !suppressedSet.has(pair.en),
  ).map((pair) => ({ ...pair }))
}

/** Whether a path is part of the static sitemap set. */
export function isKnownStaticSitemapPath(pathname: string | null | undefined): boolean {
  return typeof pathname === 'string' && KNOWN_STATIC_SITEMAP_PATHS.has(pathname)
}

/**
 * Hubs, guides and browse landings can legitimately become `noindex` when
 * empty/sparse. Home/search/agent and index pages are not observed for robots.
 */
export function isNoindexObservableSitemapPath(pathname: string | null | undefined): boolean {
  return (
    typeof pathname === 'string' &&
    isKnownStaticSitemapPath(pathname) &&
    NOINDEX_OBSERVABLE_PATH.test(pathname)
  )
}

/** Validates/dedupes public numeric ad ids and hard-caps the listing sitemap. */
export function normalizeSitemapAdIds(
  adIds: readonly number[],
  limit: number = SITEMAP_LISTING_MAX_IDS,
): number[] {
  const cap = Math.max(0, Math.min(SITEMAP_LISTING_MAX_IDS, Math.trunc(limit)))
  const seen = new Set<number>()
  const ids: number[] = []
  for (const id of adIds) {
    if (ids.length >= cap) break
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

function listingPairs(adIds: readonly number[]): PathPair[] {
  return normalizeSitemapAdIds(adIds).map((id) => ({
    mk: `/mk/ad/${id}`,
    en: `/en/ad/${id}`,
  }))
}

function renderUrlEntries(origin: string, pair: PathPair): string[] {
  const alternates = [
    `    <xhtml:link rel="alternate" hreflang="mk" href="${absoluteUrl(origin, pair.mk)}"/>`,
    `    <xhtml:link rel="alternate" hreflang="en" href="${absoluteUrl(origin, pair.en)}"/>`,
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${absoluteUrl(origin, pair.mk)}"/>`,
  ]
  return [pair.mk, pair.en].map((loc) =>
    ['  <url>', `    <loc>${absoluteUrl(origin, loc)}</loc>`, ...alternates, '  </url>'].join('\n'),
  )
}

function renderUrlset(origin: string, pairs: readonly PathPair[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...pairs.flatMap((pair) => renderUrlEntries(origin, pair)),
    '</urlset>',
    '',
  ].join('\n')
}

/**
 * Static pages sitemap (also kept as `buildSitemapXml` for callers/tests).
 * Never contains speculative `lastmod` values and never fetches upstream.
 */
export async function buildSitemapXml(
  origin: string = SITE_URL,
  options: StaticSitemapOptions = {},
): Promise<string> {
  const siteOrigin = normalizeSiteOrigin(origin)
  return renderUrlset(siteOrigin, listStaticSitemapPairs(options))
}

/** Dynamic listing sitemap derived only from recent observed public ad ids. */
export function buildListingSitemapXml(
  origin: string = SITE_URL,
  adIds: readonly number[] = [],
): string {
  const siteOrigin = normalizeSiteOrigin(origin)
  return renderUrlset(siteOrigin, listingPairs(adIds))
}

/**
 * Opted-in seller sitemap: each seller profile pair plus all public ad URLs in
 * its bounded snapshot. Only D1 snapshots are rendered; no upstream lookup.
 */
export function buildSellerSitemapXml(
  origin: string = SITE_URL,
  groups: readonly SellerSitemapGroup[] = [],
): string {
  const siteOrigin = normalizeSiteOrigin(origin)
  const pairs: PathPair[] = []
  const seenSellers = new Set<number>()
  const seenAds = new Set<number>()
  let adCount = 0
  for (const group of groups) {
    if (!Number.isSafeInteger(group.sellerId) || group.sellerId <= 0) continue
    if (seenSellers.has(group.sellerId)) continue
    seenSellers.add(group.sellerId)
    pairs.push({
      mk: `/mk/seller/${group.sellerId}`,
      en: `/en/seller/${group.sellerId}`,
    })
    for (const adId of group.adIds) {
      if (adCount >= SITEMAP_SELLER_MAX_AD_IDS) break
      if (!Number.isSafeInteger(adId) || adId <= 0 || seenAds.has(adId)) continue
      seenAds.add(adId)
      adCount += 1
      pairs.push({ mk: `/mk/ad/${adId}`, en: `/en/ad/${adId}` })
    }
  }
  return renderUrlset(siteOrigin, pairs)
}

/**
 * Sitemap index for `/sitemap.xml`: static pages plus optional seller and
 * listing children when populated. No speculative `lastmod`.
 */
export function buildSitemapIndexXml(
  origin: string = SITE_URL,
  options: SitemapIndexOptions = {},
): string {
  const siteOrigin = normalizeSiteOrigin(origin)
  const children = [`${siteOrigin}/sitemap-pages.xml`]
  if (options.includeSellers) children.push(`${siteOrigin}/sitemap-sellers.xml`)
  if (options.includeAds) children.push(`${siteOrigin}/sitemap-ads.xml`)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...children.flatMap((child) => [
      '  <sitemap>',
      `    <loc>${escapeXml(child)}</loc>`,
      '  </sitemap>',
    ]),
    '</sitemapindex>',
    '',
  ].join('\n')
}
