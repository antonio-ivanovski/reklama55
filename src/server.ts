import handler from '@tanstack/react-start/server-entry'

import { apiApp } from './server/api/app'
import { finalizeWorkerResponse } from './server/security.server'

export { Reklama5ProxyContainer } from './server/reklama5-proxy.server'

const API_PATHS = new Set(['/openapi.json', '/llms.txt', '/robots.txt', '/sitemap.xml', '/mcp'])
const MAX_LOGGED_ERROR_CHARS = 300

function isApiPath(pathname: string): boolean {
  return pathname.startsWith('/api/') || API_PATHS.has(pathname)
}

function internalErrorResponse(isApi: boolean): Response {
  if (isApi) {
    return new Response(
      JSON.stringify({
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error', retryable: false },
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      },
    )
  }
  return new Response('Internal Server Error', {
    status: 500,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export default {
  async fetch(request, env, ctx) {
    const startedAt = performance.now()
    const url = new URL(request.url)
    const requestId = crypto.randomUUID()
    const isApi = isApiPath(url.pathname)

    let response: Response
    let errorMessage: string | null = null
    try {
      response = isApi ? await apiApp.fetch(request, env, ctx) : await handler.fetch(request)
    } catch (error) {
      errorMessage = (error instanceof Error ? error.message : String(error)).slice(
        0,
        MAX_LOGGED_ERROR_CHARS,
      )
      response = internalErrorResponse(isApi)
    }

    if (response.status >= 500) {
      console.error(
        JSON.stringify({
          message: 'request failed',
          requestId,
          method: request.method,
          path: url.pathname,
          status: response.status,
          durationMs: Math.round(performance.now() - startedAt),
          ...(errorMessage === null ? {} : { error: errorMessage }),
        }),
      )
    }

    return finalizeWorkerResponse(response, {
      requestUrl: url.href,
      requestId,
    })
  },
} satisfies ExportedHandler<Env>
