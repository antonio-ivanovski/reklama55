import { Hono, type Context } from 'hono'

import type { AdDetail, Seller } from '#/lib/domain'
import { sanitizeFiltersWithSchema } from '#/lib/filters'
import { orderCategoriesByPrior } from '#/lib/ordering'
import {
  cleanSearchState,
  extractFilters,
  parseSearchUrl,
  searchStateToParams,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import { handleAgentChatRequest } from '#/server/agent/chat.server'
import { unsubscribeApp } from '#/server/notifications/email.server'
import {
  checkRateLimit,
  getClientIp,
  getRateLimitBucket,
  RATE_LIMIT_WINDOW_SECONDS,
  rateLimitExceededResponse,
  rateLimitKey,
} from '#/server/security.server'
import { getAdById, getAdEnrichment, getSimilarAds } from '#/server/services/ads.server'
import { getFilterSchema } from '#/server/services/filters.server'
import { getPriceContextForAd } from '#/server/services/price-context.server'
import {
  SearchStreamCursorError,
  searchStream,
  splitPromoted,
} from '#/server/services/search.server'
import {
  hasSellerSitemapEntries,
  loadSellerSitemapGroups,
} from '#/server/services/seller-discovery.server'
import { findCategoryById, getTaxonomy } from '#/server/services/taxonomy.server'
import {
  hasRecentSitemapAds,
  loadSitemapAdIds,
  loadSuppressedSitemapPaths,
} from '#/server/sitemap/observations.server'

import { accountApp } from './account'
import { apiErrorBody, handleApiError, jsonError } from './errors'
import { buildLlmsTxt } from './llms'
import { handleMcpPost, mcpMethodNotAllowed, mcpToolNamesForEnv } from './mcp'
import {
  API_ENDPOINTS,
  API_VERSION,
  DATA_SOURCE,
  DISCLAIMER,
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  SITE_NAME,
  SITE_URL,
} from './meta'
import { openapiDocument } from './openapi'
import { requestOrigin } from './origin'
import { buildRobotsTxt } from './robots'
import {
  buildListingSitemapXml,
  buildSellerSitemapXml,
  buildSitemapIndexXml,
  buildSitemapXml,
} from './sitemap'

export interface PublicSeller {
  id: Seller['id']
  name: Seller['name']
  city: Seller['city']
  municipality: Seller['municipality']
  isVerified: Seller['isVerified']
  isPremium: Seller['isPremium']
  isCompany: Seller['isCompany']
  logoUrl: Seller['logoUrl']
}

export type PublicAdDetail = Omit<AdDetail, 'seller'> & { seller: PublicSeller | null }

/**
 * Strips seller contact details, social links, description and listing
 * previews from a public REST ad detail while keeping the seller's public
 * identity fields.
 */
export function toPublicAdDetail(ad: AdDetail): PublicAdDetail {
  if (!ad.seller) return { ...ad, seller: null }
  const seller = ad.seller
  return {
    ...ad,
    seller: {
      id: seller.id,
      name: seller.name,
      city: seller.city,
      municipality: seller.municipality,
      isVerified: seller.isVerified,
      isPremium: seller.isPremium,
      isCompany: seller.isCompany,
      logoUrl: seller.logoUrl,
    },
  }
}

const CORS_PATHS = new Set(['/openapi.json', '/api/openapi.json', '/llms.txt'])
const DEFAULT_SIMILAR_LIMIT = 6
const MAX_SIMILAR_LIMIT = 12
const MAX_ENRICHMENT_IDS = 8

function isCorsPath(pathname: string): boolean {
  if (pathname === '/api/v1/account' || pathname.startsWith('/api/v1/account/')) return false
  return CORS_PATHS.has(pathname) || pathname === '/api/v1' || pathname.startsWith('/api/v1/')
}

function parsePositiveIntStrict(raw: string | null): number | null {
  if (raw === null || !/^[1-9]\d{0,9}$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

async function ensureKnownCategory(c: Context, categoryId: number): Promise<Response | null> {
  const taxonomy = await getTaxonomy()
  if (findCategoryById(taxonomy, categoryId)) return null
  return jsonError(c, 404, 'CATEGORY_NOT_FOUND', 'Category not found')
}

function withCorsAndNosniff(response: Response, cors: boolean): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  if (cors) {
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Content-Type')
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export const apiApp = new Hono<{ Bindings: Env }>()

apiApp.use('*', async (c, next) => {
  const cors = isCorsPath(c.req.path)
  if (cors && c.req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }
  const bucket = getRateLimitBucket(c.req.path)
  if (bucket !== null && c.req.method !== 'OPTIONS') {
    const key = rateLimitKey(bucket, getClientIp(c.req.raw))
    const result = await checkRateLimit(c.env, key)
    if (!result.allowed) {
      const response = rateLimitExceededResponse(
        result.retryAfterSeconds ?? RATE_LIMIT_WINDOW_SECONDS,
      )
      return withCorsAndNosniff(response, cors)
    }
  }
  await next()
  c.res.headers.set('X-Content-Type-Options', 'nosniff')
  if (cors) {
    c.res.headers.set('Access-Control-Allow-Origin', '*')
    c.res.headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS')
    c.res.headers.set('Access-Control-Allow-Headers', 'Content-Type')
  }
  return undefined
})

apiApp.onError((error, c) => handleApiError(c, error, c.req.path))

apiApp.route('/api/v1/account', accountApp)
apiApp.route('/api/notifications/unsubscribe', unsubscribeApp)

// Same-origin AI chat endpoint: not part of the public API, OpenAPI, CORS or MCP.
apiApp.all('/api/agent/chat', (c) => handleAgentChatRequest(c.req.raw, c.env))

apiApp.notFound((c) => c.json(apiErrorBody('NOT_FOUND', 'Route not found', false), 404))

apiApp.get('/api/v1/meta', (c) =>
  c.json(
    {
      name: SITE_NAME,
      description:
        'Public read-only REST API from reklama55, an independent, non-commercial experiment using listing data from Reklama5, normalized for agents and developers.',
      version: API_VERSION,
      siteUrl: SITE_URL,
      endpoints: API_ENDPOINTS,
      openapi: '/api/openapi.json',
      mcp: '/mcp',
      mcpTools: mcpToolNamesForEnv(c.env),
      mcpProtocolVersions: [...MCP_SUPPORTED_PROTOCOL_VERSIONS],
      llms: '/llms.txt',
      dataSource: DATA_SOURCE,
      disclaimer: DISCLAIMER,
    },
    200,
    { 'Cache-Control': 'public, max-age=300' },
  ),
)

const serveOpenApi = (c: Context) =>
  c.json(openapiDocument, 200, { 'Cache-Control': 'public, max-age=3600' })

apiApp.get('/api/openapi.json', serveOpenApi)
apiApp.get('/openapi.json', serveOpenApi)

apiApp.get('/llms.txt', (c) =>
  c.body(buildLlmsTxt(c.env), 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  }),
)

apiApp.get('/robots.txt', (c) =>
  c.body(buildRobotsTxt(requestOrigin(c.req.url)), 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  }),
)

function sitemapQueryRedirect(c: Context, targetPath: string): Response | null {
  if (!new URL(c.req.url).search) return null
  return new Response(null, {
    status: 301,
    headers: {
      Location: `${requestOrigin(c.req.url)}${targetPath}`,
      'Cache-Control': 'public, max-age=3600',
    },
  })
}

const SITEMAP_XML_HEADERS = { 'Content-Type': 'application/xml; charset=utf-8' } as const

apiApp.get('/sitemap.xml', async (c) => {
  const redirect = sitemapQueryRedirect(c, '/sitemap.xml')
  if (redirect) return redirect
  try {
    const [includeAds, includeSellers] = await Promise.all([
      hasRecentSitemapAds(c.env),
      hasSellerSitemapEntries(c.env),
    ])
    const xml = buildSitemapIndexXml(requestOrigin(c.req.url), { includeAds, includeSellers })
    return c.body(xml, 200, {
      ...SITEMAP_XML_HEADERS,
      'Cache-Control': 'public, max-age=600',
    })
  } catch (error) {
    return handleApiError(c, error, '/sitemap.xml')
  }
})

apiApp.get('/sitemap-pages.xml', async (c) => {
  const redirect = sitemapQueryRedirect(c, '/sitemap-pages.xml')
  if (redirect) return redirect
  try {
    const suppressedPaths = await loadSuppressedSitemapPaths(c.env)
    const xml = await buildSitemapXml(requestOrigin(c.req.url), { suppressedPaths })
    return c.body(xml, 200, {
      ...SITEMAP_XML_HEADERS,
      'Cache-Control': 'public, max-age=3600',
    })
  } catch (error) {
    return handleApiError(c, error, '/sitemap-pages.xml')
  }
})

apiApp.get('/sitemap-ads.xml', async (c) => {
  const redirect = sitemapQueryRedirect(c, '/sitemap-ads.xml')
  if (redirect) return redirect
  try {
    const adIds = await loadSitemapAdIds(c.env)
    const xml = buildListingSitemapXml(requestOrigin(c.req.url), adIds)
    return c.body(xml, 200, {
      ...SITEMAP_XML_HEADERS,
      'Cache-Control': 'public, max-age=600',
    })
  } catch (error) {
    return handleApiError(c, error, '/sitemap-ads.xml')
  }
})

apiApp.get('/sitemap-sellers.xml', async (c) => {
  const redirect = sitemapQueryRedirect(c, '/sitemap-sellers.xml')
  if (redirect) return redirect
  try {
    const groups = await loadSellerSitemapGroups(c.env)
    const xml = buildSellerSitemapXml(requestOrigin(c.req.url), groups)
    return c.body(xml, 200, {
      ...SITEMAP_XML_HEADERS,
      'Cache-Control': 'public, max-age=600',
    })
  } catch (error) {
    return handleApiError(c, error, '/sitemap-sellers.xml')
  }
})

apiApp.post('/mcp', (c) => handleMcpPost(c.req.raw, c.env))
apiApp.all('/mcp', () => mcpMethodNotAllowed())

apiApp.get('/api/v1/taxonomy/categories', async (c) => {
  const path = '/api/v1/taxonomy/categories'
  try {
    const url = new URL(c.req.url)
    const levelRaw = url.searchParams.get('level')
    const parentRaw = url.searchParams.get('parentId')

    let level: number | null = null
    if (levelRaw !== null) {
      const parsed = parsePositiveIntStrict(levelRaw)
      if (parsed === null || parsed < 1 || parsed > 4) {
        return jsonError(c, 400, 'INVALID_LEVEL', 'level must be an integer between 1 and 4')
      }
      level = parsed
    }

    let parentId: number | null = null
    if (parentRaw !== null) {
      const parsed = parsePositiveIntStrict(parentRaw)
      if (parsed === null) {
        return jsonError(c, 400, 'INVALID_PARENT', 'parentId must be a positive integer')
      }
      parentId = parsed
    }

    const taxonomy = await getTaxonomy()
    let categories = taxonomy.categories
    if (level !== null) categories = categories.filter((category) => category.level === level)
    if (parentId !== null)
      categories = categories.filter((category) => category.parentId === parentId)
    categories = orderCategoriesByPrior(categories, taxonomy.categories)

    return c.json({ count: categories.length, categories }, 200, {
      'Cache-Control': 'public, max-age=3600',
    })
  } catch (error) {
    return handleApiError(c, error, path)
  }
})

apiApp.get('/api/v1/taxonomy/cities', async (c) => {
  try {
    const taxonomy = await getTaxonomy()
    return c.json({ count: taxonomy.cities.length, cities: taxonomy.cities }, 200, {
      'Cache-Control': 'public, max-age=3600',
    })
  } catch (error) {
    return handleApiError(c, error, '/api/v1/taxonomy/cities')
  }
})

apiApp.get('/api/v1/search', async (c) => {
  try {
    const url = new URL(c.req.url)
    const parsed = parseSearchUrl(Object.fromEntries(url.searchParams.entries()))
    delete parsed.view
    const cursorRaw = url.searchParams.get('cursor')

    const effective = cleanSearchState(parsed)
    if (effective.cat) {
      const unknownCategory = await ensureKnownCategory(c, effective.cat)
      if (unknownCategory) return unknownCategory
    }
    const filterSchema = effective.cat ? await getFilterSchema(effective.cat) : null
    const validFilters = sanitizeFiltersWithSchema(extractFilters(effective), filterSchema)
    const validated = withoutPropertyFilters(effective)
    for (const [key, value] of Object.entries(validFilters)) {
      validated[key as `f${string}`] = value
    }

    const params = searchStateToParams(validated)
    const stream = await searchStream({
      criteria: validated,
      cursor: cursorRaw,
      limit: 45,
    })
    const state: SearchUrlState = validated
    const { promoted, organic } = splitPromoted(stream.items)

    return c.json(
      {
        query: state,
        sort: params.sort,
        total: stream.total,
        nextCursor: stream.nextCursor,
        windowCapped: stream.windowCapped,
        counts: {
          promoted: promoted.length,
          organic: organic.length,
        },
        items: stream.items,
      },
      200,
      { 'Cache-Control': 'public, max-age=60' },
    )
  } catch (error) {
    if (error instanceof SearchStreamCursorError) {
      return jsonError(c, 400, 'INVALID_CURSOR', error.message)
    }
    return handleApiError(c, error, '/api/v1/search')
  }
})

apiApp.get('/api/v1/filters', async (c) => {
  try {
    const url = new URL(c.req.url)
    const catId = parsePositiveIntStrict(url.searchParams.get('catId'))
    if (catId === null) {
      return jsonError(c, 400, 'INVALID_CATEGORY', 'catId must be a positive integer')
    }
    const unknownCategory = await ensureKnownCategory(c, catId)
    if (unknownCategory) return unknownCategory
    const schema = await getFilterSchema(catId)
    return c.json({ schema }, 200, { 'Cache-Control': 'public, max-age=3600' })
  } catch (error) {
    return handleApiError(c, error, '/api/v1/filters')
  }
})

apiApp.get('/api/v1/ads/:id', async (c) => {
  const path = '/api/v1/ads/:id'
  try {
    const id = parsePositiveIntStrict(c.req.param('id'))
    if (id === null) return jsonError(c, 400, 'INVALID_AD_ID', 'id must be a positive integer')
    const ad = await getAdById(id)
    if (!ad) return jsonError(c, 404, 'NOT_FOUND', 'Ad not found')
    return c.json({ ad: toPublicAdDetail(ad) }, 200, {
      'Cache-Control': 'public, max-age=120',
    })
  } catch (error) {
    return handleApiError(c, error, path)
  }
})

apiApp.get('/api/v1/ads/:id/similar', async (c) => {
  const path = '/api/v1/ads/:id/similar'
  try {
    const id = parsePositiveIntStrict(c.req.param('id'))
    if (id === null) return jsonError(c, 400, 'INVALID_AD_ID', 'id must be a positive integer')

    const url = new URL(c.req.url)
    const limitRaw = url.searchParams.get('limit')
    let limit = DEFAULT_SIMILAR_LIMIT
    if (limitRaw !== null) {
      const parsedLimit = parsePositiveIntStrict(limitRaw)
      if (parsedLimit === null || parsedLimit > MAX_SIMILAR_LIMIT) {
        return jsonError(
          c,
          400,
          'INVALID_LIMIT',
          `limit must be an integer between 1 and ${MAX_SIMILAR_LIMIT}`,
        )
      }
      limit = parsedLimit
    }

    const ad = await getAdById(id)
    if (!ad) return jsonError(c, 404, 'NOT_FOUND', 'Ad not found')
    const items = await getSimilarAds(ad, limit)
    return c.json({ items, count: items.length }, 200, {
      'Cache-Control': 'public, max-age=120',
    })
  } catch (error) {
    return handleApiError(c, error, path)
  }
})

apiApp.get('/api/v1/ads/:id/price-context', async (c) => {
  const path = '/api/v1/ads/:id/price-context'
  try {
    const id = parsePositiveIntStrict(c.req.param('id'))
    if (id === null) return jsonError(c, 400, 'INVALID_AD_ID', 'id must be a positive integer')
    const ad = await getAdById(id)
    if (!ad) return jsonError(c, 404, 'NOT_FOUND', 'Ad not found')
    const context = await getPriceContextForAd(ad)
    return c.json({ ad_id: id, context }, 200, {
      'Cache-Control': 'public, max-age=600',
    })
  } catch (error) {
    return handleApiError(c, error, path)
  }
})

apiApp.get('/api/v1/row-enrichments', async (c) => {
  try {
    const url = new URL(c.req.url)
    const raw = url.searchParams.get('ids')
    if (raw === null || raw.trim() === '') {
      return jsonError(
        c,
        400,
        'INVALID_IDS',
        `ids must be 1-${MAX_ENRICHMENT_IDS} comma-separated positive integers`,
      )
    }
    const tokens = raw.split(',').map((token) => token.trim())
    const ids: number[] = []
    const seen = new Set<number>()
    for (const token of tokens) {
      const parsed = parsePositiveIntStrict(token)
      if (parsed === null) {
        return jsonError(
          c,
          400,
          'INVALID_IDS',
          `ids must be 1-${MAX_ENRICHMENT_IDS} comma-separated positive integers`,
        )
      }
      if (seen.has(parsed)) continue
      seen.add(parsed)
      ids.push(parsed)
    }
    if (ids.length === 0) {
      return jsonError(
        c,
        400,
        'INVALID_IDS',
        `ids must be 1-${MAX_ENRICHMENT_IDS} comma-separated positive integers`,
      )
    }
    if (ids.length > MAX_ENRICHMENT_IDS) {
      return jsonError(
        c,
        400,
        'TOO_MANY_IDS',
        `At most ${MAX_ENRICHMENT_IDS} unique ad ids are allowed`,
      )
    }
    const enrichments = await getAdEnrichment(ids)
    return c.json({ enrichments }, 200, { 'Cache-Control': 'public, max-age=120' })
  } catch (error) {
    return handleApiError(c, error, '/api/v1/row-enrichments')
  }
})
