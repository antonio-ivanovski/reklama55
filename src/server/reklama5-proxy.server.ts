import { DurableObject } from 'cloudflare:workers'

const CONTAINER_PORT = 8080
const INACTIVITY_TIMEOUT_MS = 3 * 60 * 1000
const READY_ATTEMPTS = 160
const READY_DELAY_MS = 250
const MAX_PROXIED_BODY_BYTES = 2 * 1024 * 1024

async function secretsEqual(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false
  const encoder = new TextEncoder()
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  const a = new Uint8Array(providedHash)
  const b = new Uint8Array(expectedHash)
  let diff = 0
  for (let index = 0; index < a.length; index += 1) {
    diff |= (a[index] ?? 0) ^ (b[index] ?? 0)
  }
  return diff === 0
}

/**
 * Single Durable Object that owns the upstream-proxy container.
 * The Worker only reaches it through the REKLAMA5_PROXY binding; the container
 * itself is not exposed publicly.
 */
export class Reklama5ProxyContainer extends DurableObject<Env> {
  private starting: Promise<void> | undefined
  private monitoring: Promise<void> | undefined

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const container = ctx.container
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS))
      this.observeExit()
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname !== '/fetch') {
      return Response.json({ error: 'not_found' }, { status: 404 })
    }

    const token = request.headers.get('x-proxy-token') ?? ''
    const expectedToken = this.env.UPSTREAM_PROXY_TOKEN
    if (!expectedToken || !(await secretsEqual(token, expectedToken))) {
      return Response.json({ error: 'unauthorized' }, { status: 401 })
    }

    const upstreamUrl = url.searchParams.get('url')
    if (!upstreamUrl) {
      return Response.json({ error: 'missing_url' }, { status: 400 })
    }

    const method = request.method.toUpperCase()
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return Response.json({ error: 'method_not_allowed' }, { status: 405 })
    }

    let body: ArrayBuffer | undefined
    if (method !== 'GET') {
      body = await request.arrayBuffer()
      if (body.byteLength > MAX_PROXIED_BODY_BYTES) {
        return Response.json({ error: 'request_too_large' }, { status: 413 })
      }
    }

    try {
      this.starting ??= this.startAndWaitForPort().finally(() => {
        this.starting = undefined
      })
      await this.starting

      const target = new URL('http://container/fetch')
      target.searchParams.set('url', upstreamUrl)
      const headers = new Headers({ 'x-proxy-token': token })
      const contentType = request.headers.get('content-type')
      if (contentType) headers.set('content-type', contentType)

      const container = this.ctx.container
      if (!container) {
        return Response.json({ error: 'proxy_unavailable' }, { status: 502 })
      }
      const forwarded = new Request(target, { method, headers, body })
      return await container.getTcpPort(CONTAINER_PORT).fetch(forwarded)
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'upstream proxy failed',
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      return Response.json({ error: 'proxy_unavailable' }, { status: 502 })
    }
  }

  private async startAndWaitForPort(): Promise<void> {
    const container = this.ctx.container
    if (!container) throw new Error('No container is configured for this Durable Object')

    if (!container.running) {
      const token = this.env.UPSTREAM_PROXY_TOKEN
      if (!token) throw new Error('UPSTREAM_PROXY_TOKEN secret is missing')
      container.start({
        image: container.images.base,
        instance: 'lite',
        enableInternet: true,
        env: { PROXY_TOKEN: token },
      })
    }

    this.observeExit()
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS)

    const port = container.getTcpPort(CONTAINER_PORT)
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt += 1) {
      try {
        // oxlint-disable-next-line eslint/no-await-in-loop -- readiness polling must run sequentially
        const response = await port.fetch('http://container/health', {
          signal: AbortSignal.timeout(1000),
        })
        // oxlint-disable-next-line eslint/no-await-in-loop -- drain the health-check body before the next attempt
        await response.body?.cancel()
        if (response.ok) return
      } catch {
        // Port is not listening yet; only the readiness probe is retried.
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- delay between sequential readiness attempts
      await new Promise((resolve) => {
        setTimeout(resolve, READY_DELAY_MS)
      })
    }
    throw new Error('Upstream proxy container did not become ready on port 8080')
  }

  private observeExit(): void {
    const container = this.ctx.container
    if (!container || this.monitoring) return
    this.monitoring = container
      .monitor()
      .then(() => console.log(JSON.stringify({ message: 'upstream proxy container exited' })))
      .catch((error: unknown) => {
        console.error(
          JSON.stringify({
            message: 'upstream proxy container failed',
            error: error instanceof Error ? error.message : String(error),
          }),
        )
      })
      .finally(() => {
        this.monitoring = undefined
      })
    this.ctx.waitUntil(this.monitoring)
  }
}
