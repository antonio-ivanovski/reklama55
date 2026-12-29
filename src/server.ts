import handler from '@tanstack/react-start/server-entry'

import { apiApp } from './server/api/app'
import { canonicalRedirectLocation } from './server/api/origin'
import { handleIndexNowKeyFileRequest, isIndexNowKeyFilePath } from './server/indexnow.server'
import { deliverAlerts } from './server/notifications/email.server'
import { formatMonitorFailureLog, monitorAlerts } from './server/notifications/monitor.server'
import { isOgPath } from './server/og/routes'
import { handleOgRequest } from './server/og/runtime.server'
import {
  finalizeWorkerResponse,
  runWithRequestId,
  withTrustedRequestId,
} from './server/security.server'
import { refreshSellerDiscoveryProfiles } from './server/services/seller-discovery.server'
import { observeSitemapResponse } from './server/sitemap/response-observer.server'

export { Reklama5ProxyContainer } from './server/reklama5-proxy.server'

const API_PATHS = new Set([
  '/openapi.json',
  '/llms.txt',
  '/robots.txt',
  '/sitemap.xml',
  '/sitemap-pages.xml',
  '/sitemap-ads.xml',
  '/sitemap-sellers.xml',
  '/mcp',
])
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
  async scheduled(controller, env) {
    const now = controller.scheduledTime
    // A failed upstream check must not block delivery of already queued alerts.
    try {
      await monitorAlerts(env, now)
    } catch (error) {
      console.error(formatMonitorFailureLog(now, error))
    }
    await deliverAlerts(env)
    await refreshSellerDiscoveryProfiles(env, { now })
  },
  async fetch(request, env, ctx) {
    const startedAt = performance.now()
    const url = new URL(request.url)
    const requestId = crypto.randomUUID()
    const redirectLocation = canonicalRedirectLocation(url)
    if (redirectLocation) {
      return finalizeWorkerResponse(
        new Response(null, { status: 301, headers: { Location: redirectLocation } }),
        { requestUrl: redirectLocation, requestId },
      )
    }
    const trustedRequest = withTrustedRequestId(request, requestId)
    const isIndexNowKeyFile = isIndexNowKeyFilePath(url.pathname, env)
    const isApi = isApiPath(url.pathname) || isIndexNowKeyFile
    const isOg = isOgPath(url.pathname)

    let response: Response
    let errorMessage: string | null = null
    try {
      response = await runWithRequestId(requestId, async () => {
        if (isOg) return handleOgRequest(trustedRequest, url, env)
        if (isIndexNowKeyFile) {
          const keyFileResponse = handleIndexNowKeyFileRequest(trustedRequest, url, env)
          if (keyFileResponse) return keyFileResponse
        }
        if (isApi) return apiApp.fetch(trustedRequest, env, ctx)
        return handler.fetch(trustedRequest)
      })
    } catch (error) {
      errorMessage = (error instanceof Error ? error.message : String(error)).slice(
        0,
        MAX_LOGGED_ERROR_CHARS,
      )
      response = internalErrorResponse(isApi)
    }

    try {
      const observation = runWithRequestId(requestId, () =>
        observeSitemapResponse(trustedRequest, url, response, env),
      )
      response = observation.response
      if (observation.task) ctx.waitUntil(observation.task)
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'sitemap observation scheduling failed',
          requestId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }),
      )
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
