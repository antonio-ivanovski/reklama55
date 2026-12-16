import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const root = join(import.meta.dir, '..')

interface ManifestIcon {
  src: string
  sizes: string
  type: string
  purpose?: string
}

interface ManifestShortcut {
  url: string
  description?: string
  icons?: ManifestIcon[]
}

interface Manifest {
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  background_color: string
  theme_color: string
  lang: string
  dir: string
  icons: ManifestIcon[]
  shortcuts: ManifestShortcut[]
}

async function readPngSize(relativePath: string): Promise<{ width: number; height: number }> {
  const file = Bun.file(join(root, relativePath))
  const head = new Uint8Array(await file.slice(0, 24).arrayBuffer())
  const view = new DataView(head.buffer)
  const signature = Array.from(head.slice(0, 8))
  expect(signature).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = String.fromCharCode(...head.slice(12, 16))
  expect(ihdr).toBe('IHDR')
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

describe('PWA manifest', () => {
  test('declares installable app metadata, icons and shortcuts', async () => {
    const manifest = (await Bun.file(join(root, 'public/manifest.webmanifest')).json()) as Manifest

    expect(manifest.name).toBe('reklama55 — огласи')
    expect(manifest.short_name).toBe('reklama55')
    expect(manifest.start_url).toBe('/mk')
    expect(manifest.scope).toBe('/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.background_color).toBe('#F2F4EF')
    expect(manifest.theme_color).toBe('#F2F4EF')
    expect(manifest.lang).toBe('mk')
    expect(manifest.dir).toBe('ltr')

    expect(manifest.icons.some((icon) => icon.sizes === '192x192')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.purpose === 'any')).toBe(
      true,
    )
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
    expect(manifest.icons.some((icon) => icon.sizes === '180x180')).toBe(true)

    const shortcutUrls = manifest.shortcuts.map((shortcut) => shortcut.url)
    expect(shortcutUrls).toEqual(['/mk/search', '/mk/saved', '/mk/compare'])
    expect(manifest.shortcuts.every((shortcut) => Boolean(shortcut.description))).toBe(true)
  })

  test('all declared icons and offline assets exist', () => {
    const iconPaths = [
      'public/icons/icon-192.png',
      'public/icons/icon-512.png',
      'public/icons/icon-maskable-512.png',
      'public/icons/apple-touch-icon.png',
      'public/icons/badge-72.png',
    ]
    for (const path of iconPaths) {
      expect(existsSync(join(root, path))).toBe(true)
    }
    expect(existsSync(join(root, 'public/offline.html'))).toBe(true)
    expect(existsSync(join(root, 'public/sw.template.js'))).toBe(true)
  })

  test('icon PNG headers and dimensions are valid', async () => {
    expect(await readPngSize('public/icons/icon-192.png')).toEqual({ width: 192, height: 192 })
    expect(await readPngSize('public/icons/icon-512.png')).toEqual({ width: 512, height: 512 })
    expect(await readPngSize('public/icons/icon-maskable-512.png')).toEqual({
      width: 512,
      height: 512,
    })
    expect(await readPngSize('public/icons/apple-touch-icon.png')).toEqual({
      width: 180,
      height: 180,
    })
    expect(await readPngSize('public/icons/badge-72.png')).toEqual({ width: 72, height: 72 })
  })
})

const SW_ORIGIN = 'https://reklama55.test'
const SHELL_CACHE = 'reklama55-shell-v3-dev'
const ASSETS_CACHE = 'reklama55-assets-v3-dev'
const PAGES_CACHE = 'reklama55-pages-v3-dev'
const VISUALS_CACHE = 'reklama55-visuals-v3-dev'

class FakeResponse {
  body: string
  status: number
  ok: boolean
  redirected: boolean
  type: string
  headers: { get: (name: string) => string | null }

  constructor(
    body: string,
    init: {
      status?: number
      headers?: Record<string, string>
      redirected?: boolean
      type?: string
    } = {},
  ) {
    this.body = body
    this.status = init.status ?? 200
    this.ok = this.status >= 200 && this.status < 300
    this.redirected = init.redirected ?? false
    this.type = init.type ?? 'basic'
    const headers = init.headers ?? {}
    this.headers = {
      get: (name: string) => {
        const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase())
        return key ? (headers[key] ?? null) : null
      },
    }
  }

  clone(): FakeResponse {
    return new FakeResponse(this.body, {
      status: this.status,
      headers: { 'content-type': this.headers.get('content-type') ?? '' },
      redirected: this.redirected,
      type: this.type,
    })
  }
}

interface FetchEventLike {
  request: {
    method: string
    url: string
    mode: string
    destination: string
  }
  responsePromise: Promise<FakeResponse> | null
  respondWith(promise: Promise<FakeResponse> | FakeResponse): void
}

interface HarnessInit {
  signal?: AbortSignal
}

interface SwHarnessOptions {
  fetch?: (
    url: URL,
    init: HarnessInit | undefined,
    input: unknown,
  ) => Promise<FakeResponse | undefined> | FakeResponse | undefined
}

function withPrecache(source: string, critical: string[], optional: string[]): string {
  return source
    .replace(
      'const PRECACHE_ASSETS = /* __PRECACHE_ASSETS__ */ []',
      `const PRECACHE_ASSETS = ${JSON.stringify(critical)}`,
    )
    .replace(
      'const PRECACHE_OPTIONAL_ASSETS = /* __PRECACHE_OPTIONAL_ASSETS__ */ []',
      `const PRECACHE_OPTIONAL_ASSETS = ${JSON.stringify(optional)}`,
    )
}

function createSwHarness(source: string, options: SwHarnessOptions = {}) {
  let online = true
  const listeners = new Map<string, ((event: unknown) => void)[]>()
  const stores = new Map<string, Map<string, FakeResponse>>()
  const fetchCalls: string[] = []
  let skipWaitingCount = 0
  let claimCount = 0

  function normalizeKey(key: string | { url: string }): string {
    const raw = typeof key === 'string' ? key : key.url
    const url = new URL(raw, SW_ORIGIN)
    return url.pathname + url.search
  }

  function getStore(name: string): Map<string, FakeResponse> {
    let store = stores.get(name)
    if (!store) {
      store = new Map<string, FakeResponse>()
      stores.set(name, store)
    }
    return store
  }

  const caches = {
    async open(name: string) {
      const store = getStore(name)
      return {
        async put(key: string | { url: string }, response: FakeResponse) {
          store.set(normalizeKey(key), response)
        },
        async match(key: string | { url: string }) {
          return store.get(normalizeKey(key))
        },
        async keys() {
          return [...store.keys()]
        },
        async delete(key: string | { url: string }) {
          return store.delete(normalizeKey(key))
        },
        async add() {},
        async addAll() {},
      }
    },
    async match(): Promise<FakeResponse | undefined> {
      throw new Error('Service worker must match within a specific cache, not caches.match')
    },
    async keys() {
      return [...stores.keys()]
    },
    async delete(name: string) {
      return stores.delete(name)
    },
  }

  const selfObject = {
    location: { origin: SW_ORIGIN },
    addEventListener(type: string, listener: (event: unknown) => void) {
      const set = listeners.get(type) ?? []
      set.push(listener)
      listeners.set(type, set)
    },
    clients: {
      claim: async () => {
        claimCount += 1
      },
    },
    skipWaiting: async () => {
      skipWaitingCount += 1
    },
  }

  const sandbox: Record<string, unknown> = {
    self: selfObject,
    caches,
    fetch: async (input: unknown, init?: HarnessInit) => {
      if (!online) throw new Error('offline')
      const raw =
        typeof input === 'string'
          ? input
          : typeof input === 'object' && input !== null && 'url' in input
            ? String(input.url)
            : String(input)
      const url = new URL(raw, SW_ORIGIN)
      fetchCalls.push(url.pathname + url.search)
      if (options.fetch) {
        const custom = await options.fetch(url, init, input)
        if (custom !== undefined) return custom
      }
      return new FakeResponse(`<html>${url.pathname}</html>`, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    },
    Response: FakeResponse,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox)

  async function dispatchLifecycle(type: 'install' | 'activate'): Promise<void> {
    let waited: Promise<unknown> | undefined
    const event = {
      waitUntil(promise: Promise<unknown>) {
        waited = promise
      },
    }
    for (const listener of listeners.get(type) ?? []) listener(event)
    if (!waited) throw new Error(`Service worker did not waitUntil during ${type}`)
    await waited
  }

  async function dispatchMessage(data: unknown): Promise<void> {
    let waited: Promise<unknown> | undefined
    const event = {
      data,
      waitUntil(promise: Promise<unknown>) {
        waited = promise
      },
    }
    for (const listener of listeners.get('message') ?? []) listener(event)
    if (waited) await waited
  }

  async function fetchRequest(
    path: string,
    init: { mode?: string; destination?: string; method?: string } = {},
  ): Promise<FakeResponse | null> {
    const event: FetchEventLike = {
      request: {
        method: init.method ?? 'GET',
        url: new URL(path, SW_ORIGIN).href,
        mode: init.mode ?? 'cors',
        destination: init.destination ?? '',
      },
      responsePromise: null,
      respondWith(promise: Promise<FakeResponse> | FakeResponse) {
        event.responsePromise = Promise.resolve(promise)
      },
    }
    for (const listener of listeners.get('fetch') ?? []) listener(event)
    if (!event.responsePromise) return null
    return await event.responsePromise
  }

  return {
    setOnline(next: boolean) {
      online = next
    },
    fetchCalls,
    get skipWaitingCount() {
      return skipWaitingCount
    },
    get claimCount() {
      return claimCount
    },
    dispatchInstall: () => dispatchLifecycle('install'),
    dispatchActivate: () => dispatchLifecycle('activate'),
    dispatchMessage,
    cacheKeys(): string[] {
      return [...stores.keys()]
    },
    cacheStoreKeys(name: string): string[] {
      return [...(stores.get(name)?.keys() ?? [])]
    },
    seedCache(name: string, key: string, response: FakeResponse) {
      getStore(name).set(normalizeKey(key), response)
    },
    pageCacheKeys(): string[] {
      return [...(stores.get(PAGES_CACHE)?.keys() ?? [])]
    },
    async navigate(path: string): Promise<FakeResponse> {
      const response = await fetchRequest(path, { mode: 'navigate', destination: 'document' })
      if (!response) throw new Error('Service worker did not respond to navigation')
      return response
    },
    fetchRequest,
  }
}

async function readTemplate(): Promise<string> {
  return Bun.file(join(root, 'public/sw.template.js')).text()
}

describe('service worker update and cache lifecycle', () => {
  test('template waits for user-confirmed SKIP_WAITING instead of activating eagerly', async () => {
    const source = await readTemplate()
    const installBlock = source.slice(
      source.indexOf("addEventListener('install'"),
      source.indexOf("addEventListener('activate'"),
    )
    expect(installBlock).not.toContain('skipWaiting')
    expect(source).toContain('BUILD_REVISION')
    expect(source).toContain('SKIP_WAITING')
    expect(source).toContain("addEventListener('message'")

    const sw = createSwHarness(source)
    await sw.dispatchMessage({ type: 'SKIP_WAITING' })
    expect(sw.skipWaitingCount).toBe(1)
  })

  test('versioned caches purge stale app caches on activate without touching unrelated caches', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    sw.seedCache('reklama55-shell-v1', '/mk', new FakeResponse('old shell'))
    sw.seedCache('reklama55-assets-v1', '/assets/old-hash.js', new FakeResponse('old asset'))
    sw.seedCache('reklama55-pages-v2', '/mk/saved', new FakeResponse('old page'))
    sw.seedCache('unrelated-cache', '/keep', new FakeResponse('keep'))

    await sw.dispatchInstall()
    expect(sw.skipWaitingCount).toBe(0)
    await sw.dispatchActivate()

    expect(sw.claimCount).toBe(1)
    const keys = sw.cacheKeys()
    expect(keys).not.toContain('reklama55-shell-v1')
    expect(keys).not.toContain('reklama55-assets-v1')
    expect(keys).not.toContain('reklama55-pages-v2')
    expect(keys).toContain('unrelated-cache')
    expect(sw.cacheStoreKeys(SHELL_CACHE).toSorted()).toEqual([
      '/en',
      '/en/compare',
      '/en/saved',
      '/mk',
      '/mk/compare',
      '/mk/saved',
    ])
  })

  test('install fails on critical precache failure but tolerates optional failures', async () => {
    const source = withPrecache(
      await readTemplate(),
      ['/assets/index-abc.js', '/offline.html'],
      ['/icons/icon-192.png'],
    )
    const failing = createSwHarness(source, {
      fetch(url) {
        if (url.pathname === '/assets/index-abc.js') throw new Error('critical offline')
        return undefined
      },
    })
    let failed = false
    try {
      await failing.dispatchInstall()
    } catch {
      failed = true
    }
    expect(failed).toBe(true)

    const ok = createSwHarness(source, {
      fetch(url) {
        if (url.pathname === '/icons/icon-192.png') throw new Error('optional offline')
        if (url.pathname === '/assets/index-abc.js') return new FakeResponse('entry')
        return undefined
      },
    })
    await ok.dispatchInstall()
    const cached = ok.cacheStoreKeys(ASSETS_CACHE)
    expect(cached).toContain('/assets/index-abc.js')
    expect(cached).toContain('/offline.html')
    expect(cached).not.toContain('/icons/icon-192.png')
  })
})

describe('service worker navigation caching', () => {
  test('template allowlists only queryless route shells for the pages cache', async () => {
    const source = await readTemplate()
    expect(source).toContain('NAVIGATION_CACHE_ALLOWLIST')
    expect(source).toContain("url.search === ''")
    expect(source).toContain('cache.put(cacheKey')
    expect(source).toContain('CURRENT_CACHES')
  })

  test('caches only allowlisted queryless HTML navigations', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    const shell = await sw.navigate('/mk/saved')
    expect(shell.status).toBe(200)
    expect(sw.pageCacheKeys()).toEqual(['/mk/saved'])

    await sw.navigate('/mk')
    await sw.navigate('/mk/')
    await sw.navigate('/mk/ad/123')
    await sw.navigate('/mk/search')
    await sw.navigate('/mk/search?q=bmw')
    await sw.navigate('/mk/saved?tab=searches')
    await sw.navigate('/mk/account')
    await sw.navigate('/mk/agent')
    expect(sw.pageCacheKeys().toSorted()).toEqual(['/mk', '/mk/saved'])
  })

  test('serves cached route shells and locale roots offline without adding entries', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    await sw.navigate('/mk/saved')
    await sw.navigate('/en')
    await sw.navigate('/mk')
    expect(sw.pageCacheKeys().toSorted()).toEqual(['/en', '/mk', '/mk/saved'])

    sw.setOnline(false)
    const savedSearch = await sw.navigate('/mk/saved?tab=searches')
    expect(savedSearch.body).toContain('/mk/saved')
    const enAd = await sw.navigate('/en/ad/55')
    expect(enAd.body).toContain('/en')
    const mkAd = await sw.navigate('/mk/ad/55')
    expect(mkAd.body).toContain('/mk')
    const mkHome = await sw.navigate('/mk')
    expect(mkHome.body).toContain('/mk')
    expect(sw.pageCacheKeys().toSorted()).toEqual(['/en', '/mk', '/mk/saved'])
  })

  test('does not read shells from stale cache names', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    sw.seedCache('reklama55-pages-v2', '/mk', new FakeResponse('<html>old shell</html>'))
    sw.setOnline(false)
    const response = await sw.navigate('/mk')
    expect(response.status).toBe(503)
  })

  test('returns an offline 503 document when no shell is cached', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    sw.setOnline(false)
    const response = await sw.navigate('/mk/somewhere')
    expect(response.status).toBe(503)
  })

  test('falls back to the cached shell when a navigation stalls past the timeout', async () => {
    const source = (await readTemplate()).replace(
      'const NAVIGATION_TIMEOUT_MS = 4000',
      'const NAVIGATION_TIMEOUT_MS = 5',
    )
    let hang = false
    const sw = createSwHarness(source, {
      fetch(url) {
        if (url.pathname === '/mk/saved' && hang) {
          return new Promise<FakeResponse>(() => {})
        }
        return undefined
      },
    })
    await sw.navigate('/mk/saved')
    expect(sw.pageCacheKeys()).toEqual(['/mk/saved'])
    hang = true
    const fallback = await sw.navigate('/mk/saved')
    expect(fallback.status).toBe(200)
    expect(fallback.body).toContain('/mk/saved')
  })
})

describe('service worker static asset boundaries', () => {
  test('bypasses API, server functions, data, discovery and cross-origin requests', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source)
    const bypassed = [
      '/api/v1/ads',
      '/_serverFn/foo',
      '/__data.json',
      '/openapi.json',
      '/llms.txt',
      '/mcp',
      'https://other.example/assets/x.js',
    ]
    const responses = await Promise.all(bypassed.map((path) => sw.fetchRequest(path)))
    expect(responses).toEqual(bypassed.map(() => null))
    expect(sw.fetchCalls).toEqual([])
  })

  test('never caches non-basic, failed, redirected or non-200 static responses', async () => {
    const source = await readTemplate()
    const sw = createSwHarness(source, {
      fetch(url) {
        if (url.pathname === '/assets/cors.js') {
          return new FakeResponse('cross-origin', { type: 'cors' })
        }
        if (url.pathname === '/assets/redirected.js') {
          return new FakeResponse('redirected', { redirected: true })
        }
        if (url.pathname === '/assets/fail.js') {
          return new FakeResponse('failed', { status: 500 })
        }
        return undefined
      },
    })
    await sw.fetchRequest('/assets/cors.js', { destination: 'script' })
    await sw.fetchRequest('/assets/redirected.js', { destination: 'script' })
    await sw.fetchRequest('/assets/fail.js', { destination: 'script' })
    expect(sw.cacheStoreKeys(ASSETS_CACHE)).toEqual([])
  })

  test('runtime-caches illustrations and logos in a bounded visual cache', async () => {
    const source = (await readTemplate()).replace(
      'const MAX_VISUALS_CACHE_ENTRIES = 160',
      'const MAX_VISUALS_CACHE_ENTRIES = 2',
    )
    const sw = createSwHarness(source)
    await sw.fetchRequest('/illustrations/categories/car.svg', { destination: 'image' })
    await sw.fetchRequest('/illustrations/subjects/engine.svg', { destination: 'image' })
    await sw.fetchRequest('/logos/brands/bmw.svg', { destination: 'image' })
    expect(sw.cacheStoreKeys(VISUALS_CACHE)).toEqual([
      '/illustrations/subjects/engine.svg',
      '/logos/brands/bmw.svg',
    ])
    expect(sw.cacheStoreKeys(ASSETS_CACHE)).toEqual([])

    sw.setOnline(false)
    const cached = await sw.fetchRequest('/logos/brands/bmw.svg', { destination: 'image' })
    expect(cached?.status).toBe(200)
    expect(cached?.body).toContain('/logos/brands/bmw.svg')
  })
})
