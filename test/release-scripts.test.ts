import { afterEach, describe, expect, test } from 'bun:test'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const dirs: string[] = []

async function createSecretFixture(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'reklama55-client-secrets-'))
  dirs.push(dir)
  await mkdir(join(dir, 'scripts'), { recursive: true })
  await mkdir(join(dir, 'dist/client/assets'), { recursive: true })
  await cp(
    join(root, 'scripts/check-client-secrets.mjs'),
    join(dir, 'scripts/check-client-secrets.mjs'),
  )
  await Promise.all(
    Object.entries(files).map(([relativePath, content]) =>
      writeFile(join(dir, relativePath), content),
    ),
  )
  return dir
}

async function runBunScript(
  script: string,
  args: string[] = [],
  options: { cwd?: string; env?: Record<string, string> } = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(['bun', script, ...args], {
    cwd: options.cwd ?? root,
    env: options.env ? { ...process.env, ...options.env } : process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

interface MockState {
  metaRequests: number
  sitemapFailures: number
}

async function startMockSite(options: { failFirstMeta?: boolean; failSitemap?: boolean } = {}) {
  const state: MockState = { metaRequests: 0, sitemapFailures: options.failSitemap ? 999 : 0 }
  const server = createServer((request, response) => {
    const path = requestPath(request.url ?? '/')
    if (path === '/api/v1/meta') {
      state.metaRequests += 1
      if (options.failFirstMeta && state.metaRequests === 1) {
        response.writeHead(503, { 'Content-Type': 'text/plain' }).end('starting')
        return
      }
      response
        .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ name: 'reklama55', mcp: '/mcp', mcpTools: ['search_ads'] }))
      return
    }
    if (path === '/mcp') {
      request.resume()
      response
        .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ jsonrpc: '2.0', id: 'smoke', result: {} }))
      return
    }
    if (path === '/llms.txt') {
      response
        .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        .end('# reklama55\n- GET /api/v1/meta\n')
      return
    }
    if (path === '/sitemap.xml') {
      if (options.failSitemap) {
        response
          .writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
          .end('sitemap-body-sentinel')
        return
      }
      response
        .writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' })
        .end(
          '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://reklama55.example/sitemap-pages.xml</loc></sitemap></sitemapindex>',
        )
      return
    }
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found')
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('mock server has no port')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.()
        server.close(() => resolve())
      }),
  }
}

function requestPath(url: string): string {
  return new URL(url, 'http://127.0.0.1').pathname
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('client bundle secret scan script', () => {
  test('passes on a clean build with public Reklama5 links', async () => {
    const dir = await createSecretFixture({
      'dist/client/assets/index-abc123.js':
        'const link = "https://reklama5.mk/mk/ad/123"; const text = "Reklama5 listing";',
      'dist/client/offline.html': '<a href="https://reklama5.mk">Reklama5</a>',
    })
    const result = await runBunScript(join(dir, 'scripts/check-client-secrets.mjs'), [], {
      cwd: dir,
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('[client-secrets] clean')
  })

  test('fails on sensitive tokens and internal upstream URLs without echoing values', async () => {
    const dir = await createSecretFixture({
      'dist/client/assets/index-abc123.js':
        'const cfg = { UPSTREAM_PROXY_TOKEN: "do-not-echo-secret-value" }; const url = "https://reklama5.mk/apiWeb/Login";',
    })
    const result = await runBunScript(join(dir, 'scripts/check-client-secrets.mjs'), [], {
      cwd: dir,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('assets/index-abc123.js:1 [UPSTREAM_PROXY_TOKEN]')
    expect(result.stderr).toContain('assets/index-abc123.js:1 [reklama5.mk/apiWeb]')
    expect(result.stderr).not.toContain('do-not-echo-secret-value')
  })

  test('fails when dist/client is missing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reklama55-client-secrets-missing-'))
    dirs.push(dir)
    await mkdir(join(dir, 'scripts'), { recursive: true })
    await cp(
      join(root, 'scripts/check-client-secrets.mjs'),
      join(dir, 'scripts/check-client-secrets.mjs'),
    )
    const result = await runBunScript(join(dir, 'scripts/check-client-secrets.mjs'), [], {
      cwd: dir,
    })
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('client build directory not found')
  })
})

describe('post-deploy smoke script', () => {
  test('retries until all essential read-only endpoints pass', async () => {
    const mock = await startMockSite({ failFirstMeta: true })
    try {
      const result = await runBunScript(
        join(root, 'scripts/smoke-deploy.mjs'),
        ['--url', mock.origin],
        {
          env: {
            SMOKE_ATTEMPTS: '3',
            SMOKE_DELAY_MS: '5',
            SMOKE_TIMEOUT_MS: '1000',
          },
        },
      )
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('all 4 checks passed')
      expect(mock.state.metaRequests).toBe(2)
    } finally {
      await mock.close()
    }
  })

  test('fails with details after bounded attempts when an essential route is unavailable', async () => {
    const mock = await startMockSite({ failSitemap: true })
    try {
      const result = await runBunScript(
        join(root, 'scripts/smoke-deploy.mjs'),
        ['--url', mock.origin],
        {
          env: {
            SMOKE_ATTEMPTS: '2',
            SMOKE_DELAY_MS: '5',
            SMOKE_TIMEOUT_MS: '1000',
          },
        },
      )
      expect(result.exitCode).toBe(1)
      expect(result.stderr).toContain('GET /sitemap.xml (HTTP 503')
      expect(result.stderr).toContain('failed after 2 attempt(s)')
      expect(result.stderr).not.toContain('sitemap-body-sentinel')
    } finally {
      await mock.close()
    }
  })

  test('rejects placeholder production URLs', async () => {
    const result = await runBunScript(join(root, 'scripts/smoke-deploy.mjs'), [
      '--url',
      'https://reklama55.example',
    ])
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('placeholder host')
  })
})
