export { SITE_URL } from '#/lib/seo'

export const SITE_NAME = 'reklama55'
export const API_VERSION = '1.0.0'
export const API_BASE_PATH = '/api/v1'
export const DATA_SOURCE = 'Reklama5 API'
export const DISCLAIMER =
  'reklama55 is an independent, non-commercial experiment using listing data from Reklama5, with thanks to the Reklama5 team. It is not affiliated with, sponsored by, or endorsed by Reklama5. Listings are user-submitted third-party content; verify details with the seller before acting. The public read-only agent API exposes no accounts, writes, or seller contact details.'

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
      'Search listings with keyword text and explicit structured filters (q, cat, city, price, sort, page, f* filters).',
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
    description: 'Comparable EUR price context for an ad (null when data is insufficient).',
  },
  {
    method: 'GET',
    path: '/api/v1/row-enrichments',
    description: 'Batch description excerpts and specs for 1-8 ad ids (?ids=1,2,3).',
  },
]

export const MCP_TOOL_NAMES = [
  'search_ads',
  'get_ad',
  'get_ads',
  'compare_listings',
  'get_filter_options',
  'list_categories',
  'list_cities',
  'get_price_context',
  'similar_ads',
  'ask_reklama55',
] as const

export const MCP_LEGACY_PROTOCOL_VERSIONS = ['2025-03-26', '2025-06-18', '2025-11-25'] as const
export const MCP_LATEST_LEGACY_PROTOCOL_VERSION = '2025-11-25'
export const MCP_MODERN_PROTOCOL_VERSION = '2026-07-28'
export const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
  MCP_MODERN_PROTOCOL_VERSION,
  MCP_LATEST_LEGACY_PROTOCOL_VERSION,
  '2025-06-18',
  '2025-03-26',
] as const
