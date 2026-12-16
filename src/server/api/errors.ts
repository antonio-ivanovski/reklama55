import type { Context } from 'hono'

import { getRequestId } from '#/server/security.server'
import { UpstreamError, type UpstreamErrorCode } from '#/server/upstream/client.server'

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    retryable: boolean
  }
}

export type JsonErrorStatus = 400 | 404 | 405 | 413 | 500 | 502 | 503

const UPSTREAM_UNAVAILABLE_503: ReadonlySet<UpstreamErrorCode> = new Set([
  'UPSTREAM_BLOCKED',
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_NETWORK',
])

export function apiErrorBody(code: string, message: string, retryable: boolean): ApiErrorBody {
  return { error: { code, message, retryable } }
}

export function jsonError(
  c: Context,
  status: JsonErrorStatus,
  code: string,
  message: string,
  retryable = false,
): Response {
  return c.json(apiErrorBody(code, message, retryable), status)
}

/**
 * Maps thrown errors to public JSON error responses. Upstream details (URLs,
 * tokens, upstream messages) are logged server-side only and never returned.
 */
export function handleApiError(c: Context, error: unknown, path: string): Response {
  const requestId = getRequestId(c.req.raw)
  if (error instanceof UpstreamError) {
    const unavailable = UPSTREAM_UNAVAILABLE_503.has(error.code)
    const status: JsonErrorStatus = unavailable ? 503 : 502
    const retryable = unavailable ? true : error.retryable
    console.error(
      JSON.stringify({
        message: 'api upstream error',
        requestId,
        path,
        code: error.code,
        status: error.status,
      }),
    )
    return jsonError(c, status, error.code, 'Upstream unavailable', retryable)
  }

  console.error(
    JSON.stringify({
      message: 'api unexpected error',
      requestId,
      path,
      error: error instanceof Error ? error.message : String(error),
    }),
  )
  return jsonError(c, 500, 'INTERNAL_ERROR', 'Internal server error', false)
}
