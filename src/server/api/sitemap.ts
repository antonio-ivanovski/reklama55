import { listBrandHubPairs } from '#/lib/brand-hubs'
import { CURATED_CATEGORIES } from '#/lib/catalog'
import { rootCities } from '#/lib/categories'
import { listCategoryHubPairs } from '#/lib/category-hubs'
import { getTaxonomy } from '#/server/services/taxonomy.server'

import { SITE_URL } from './meta'
import { normalizeSiteOrigin } from './origin'

const PAGE_SUFFIXES = ['', '/search', '/agent'] as const

const KEY_SUBCATEGORY_IDS = [24, 158, 159, 559, 581, 582, 63, 1256] as const

const MAX_CITY_URLS = 10

interface PathPair {
  mk: string
  en: string
}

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

export async function buildSitemapXml(origin: string = SITE_URL): Promise<string> {
  const siteOrigin = normalizeSiteOrigin(origin)
  const pairs: PathPair[] = []

  for (const suffix of PAGE_SUFFIXES) {
    pairs.push({ mk: `/mk${suffix}`, en: `/en${suffix}` })
  }

  for (const hub of listCategoryHubPairs()) {
    pairs.push({ mk: hub.mk, en: hub.en })
  }

  for (const hub of listBrandHubPairs()) {
    pairs.push({ mk: hub.mk, en: hub.en })
  }

  const categoryIds: number[] = KEY_SUBCATEGORY_IDS.filter(
    (id) => !CURATED_CATEGORIES.some((category) => category.id === id),
  )
  for (const id of categoryIds) {
    pairs.push({ mk: `/mk/search?cat=${id}`, en: `/en/search?cat=${id}` })
  }

  try {
    const taxonomy = await getTaxonomy()
    const cities = rootCities(taxonomy).slice(0, MAX_CITY_URLS)
    for (const city of cities) {
      pairs.push({ mk: `/mk/search?city=${city.id}`, en: `/en/search?city=${city.id}` })
    }
  } catch {
    // Upstream unavailable: serve the bounded static URL set without city entries.
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...pairs.flatMap((pair) => renderUrlEntries(siteOrigin, pair)),
    '</urlset>',
    '',
  ].join('\n')
}
