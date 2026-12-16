import { SITE_URL } from './meta'
import { normalizeSiteOrigin } from './origin'

/**
 * Crawl rules: public pages stay crawlable so crawlers can see their meta
 * robots directives (including noindex pages), API/MCP/serverFn internals are
 * off-limits, and `/og/` images remain crawlable. The sitemap origin defaults
 * to configured SITE_URL and should be passed the request origin by routes.
 */
export function buildRobotsTxt(origin: string = SITE_URL): string {
  const siteOrigin = normalizeSiteOrigin(origin)
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /mcp',
    'Disallow: /_serverFn/',
    `Sitemap: ${siteOrigin}/sitemap.xml`,
    '',
  ].join('\n')
}
