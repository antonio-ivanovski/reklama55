import handler from '@tanstack/react-start/server-entry'

import { apiApp } from './server/api/app'

export { Reklama5ProxyContainer } from './server/reklama5-proxy.server'

const API_PATHS = new Set(['/openapi.json', '/llms.txt', '/robots.txt', '/sitemap.xml', '/mcp'])

function isApiPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || API_PATHS.has(pathname)
}

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url)
    if (isApiPath(url.pathname)) return apiApp.fetch(request, env, ctx)
    return handler.fetch(request)
  },
} satisfies ExportedHandler<Env>
