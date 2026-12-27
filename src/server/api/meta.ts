export { SITE_URL } from '#/lib/seo'

export const SITE_NAME = 'reklama55'
export const API_VERSION = '1.0.0'
export const API_BASE_PATH = '/api/v1'
export const DATA_SOURCE = 'Reklama5 API'
export const DISCLAIMER =
  'reklama55 is an independent, non-commercial experiment using listing data from Reklama5, with thanks to the Reklama5 team. It is not affiliated with, sponsored by, or endorsed by Reklama5. It has no ads, subscriptions, fees, paid placements, sale of data, or plans to monetize; promoted labels reflect Reklama5 listing data and reklama55 does not sell promotion. Reklama5 listings, content, name and trademarks belong to Reklama5 and their respective owners; original reklama55 code is MIT licensed. Listings are user-submitted third-party content; verify details with the seller before acting. The public read-only agent API exposes no accounts, writes, or seller contact details. Use the official Reklama5 site for authoritative listings, account management, posting, payments or paid services.'

export interface MetaEndpoint {
  method: 'GET'
  path: string
  description: string
}

export const API_ENDPOINTS: readonly MetaEndpoint[] = [
  {
    method: 'GET',
    path: '/api/v1/meta',
    description: 'Service metadata, endpoint list and machine-readable entry points.',
  },
  {
    method: 'GET',
    path: '/api/v1/taxonomy/categories',
    description: 'Category tree; optional level (1-4) and parentId filters.',
  },
  {
    method: 'GET',
    path: '/api/v1/taxonomy/cities',
    description: 'Cities and municipalities with coordinates and hierarchy.',
  },
  {
    method: 'GET',
    path: '/api/v1/search',
    description:
      'Search listings with keyword text and explicit structured filters (q, cat, city, price, sort, cursor, f* filters).',
  },
  {
    method: 'GET',
    path: '/api/v1/filters',
    description: 'Schema-driven filter controls for a category (?catId=).',
  },
  {
    method: 'GET',
    path: '/api/v1/ads/{id}',
    description: 'Normalized ad detail with public seller identity (no contact fields).',
  },
  {
    method: 'GET',
    path: '/api/v1/ads/{id}/similar',
    description: 'Similar organic listings for an ad (limit 1-12, default 6).',
  },
  {
    method: 'GET',
    path: '/api/v1/ads/{id}/price-context',
    description:
      'Structured comparable EUR price context with reliability and basis (null when no close cohort/model estimate passes gates).',
  },
  {
    method: 'GET',
    path: '/api/v1/row-enrichments',
    description: 'Batch description excerpts and specs for 1-8 ad ids (?ids=1,2,3).',
  },
]

/**
 * Default public read-only MCP tools. `ask_reklama55` is opt-in through the
 * server-only `MCP_ASK_ENABLED` flag and is not listed or callable by default.
 */
export const MCP_TOOL_NAMES = [
  'search_ads',
  'get_ad',
  'get_ad_images',
  'get_ads',
  'compare_listings',
  'get_filter_options',
  'list_categories',
  'list_cities',
  'get_price_context',
  'similar_ads',
] as const

export const MCP_OPT_IN_TOOL_NAMES = ['ask_reklama55'] as const

export const MCP_LEGACY_PROTOCOL_VERSIONS = ['2025-03-26', '2025-06-18', '2025-11-25'] as const
export const MCP_LATEST_LEGACY_PROTOCOL_VERSION = '2025-11-25'
export const MCP_MODERN_PROTOCOL_VERSION = '2026-07-28'
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
  MCP_MODERN_PROTOCOL_VERSION,
  MCP_LATEST_LEGACY_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
] as const
