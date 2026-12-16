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

class FakeResponse {
  body: string
  status: number
  ok: boolean
  redirected = false
  type = 'basic'
  headers: { get: (name: string) => string | null }

  constructor(body: string, init: { status?: number; headers?: Record<string, string> } = {}) {
    this.body = body
    this.status = init.status ?? 200
    this.ok = this.status >= 200 && this.status < 300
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

function createSwHarness(source: string) {
  let online = true
  const listeners = new Map<string, ((event: FetchEventLike) => void)[]>()
  const stores = new Map<string, Map<string, FakeResponse>>()

  function normalizeKey(key: string | { url: string }): string {
    const raw = typeof key === 'string' ? key : key.url
    const url = new URL(raw, SW_ORIGIN)
    return url.pathname + url.search
  }

  const caches = {
    async open(name: string) {
      let store = stores.get(name)
      if (!store) {
        store = new Map<string, FakeResponse>()
        stores.set(name, store)
      }
      const activeStore = store
      return {
        async put(key: string | { url: string }, response: FakeResponse) {
          activeStore.set(normalizeKey(key), response)
        },
        async add() {},
        async addAll() {},
      }
    },
    async match(key: string | { url: string }) {
      const normalized = normalizeKey(key)
      for (const store of stores.values()) {
        const hit = store.get(normalized)
        if (hit) return hit
      }
      return undefined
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
    addEventListener(type: string, listener: (event: FetchEventLike) => void) {
      const set = listeners.get(type) ?? []
      set.push(listener)
      listeners.set(type, set)
    },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  }

  const sandbox: Record<string, unknown> = {
    self: selfObject,
    caches,
    fetch: async (input: string | { url: string }) => {
      if (!online) throw new Error('offline')
      const raw = typeof input === 'string' ? input : input.url
      const url = new URL(raw, SW_ORIGIN)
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

  return {
    setOnline(next: boolean) {
      online = next
    },
    pageCacheKeys(): string[] {
      return [...(stores.get('reklama55-pages-v2')?.keys() ?? [])]
    },
    async navigate(path: string): Promise<FakeResponse> {
      const event: FetchEventLike = {
        request: {
          method: 'GET',
          url: new URL(path, SW_ORIGIN).href,
          mode: 'navigate',
          destination: 'document',
        },
        responsePromise: null,
        respondWith(promise: Promise<FakeResponse> | FakeResponse) {
          event.responsePromise = Promise.resolve(promise)
        },
      }
      for (const listener of listeners.get('fetch') ?? []) listener(event)
      if (!event.responsePromise) throw new Error('Service worker did not respond to navigation')
      return await event.responsePromise
    },
  }
}

describe('service worker navigation caching', () => {
  test('template skips waiting during install so updates activate eagerly', async () => {
    const source = await Bun.file(join(root, 'public/sw.template.js')).text()
    expect(source).toContain('await self.skipWaiting()')
    expect(source).not.toContain('SKIP_WAITING')
    expect(source).not.toContain("addEventListener('message'")
  })

  test('template allowlists only queryless route shells for the pages cache', async () => {
    const source = await Bun.file(join(root, 'public/sw.template.js')).text()
    expect(source).toContain('reklama55-pages-v2')
    expect(source).toContain('NAVIGATION_CACHE_ALLOWLIST')
    expect(source).toContain("url.search === ''")
    expect(source).toContain('cache.put(cacheKey')
  })

  test('caches only allowlisted queryless HTML navigations', async () => {
    const source = await Bun.file(join(root, 'public/sw.template.js')).text()
    const sw = createSwHarness(source)
    const shell = await sw.navigate('/mk/saved')
    expect(shell.status).toBe(200)
    expect(sw.pageCacheKeys()).toEqual(['/mk/saved'])

    await sw.navigate('/mk')
    await sw.navigate('/mk/')
    await sw.navigate('/mk/ad/123')
    await sw.navigate('/mk/search?q=bmw')
    await sw.navigate('/mk/saved?tab=searches')
    await sw.navigate('/mk/account')
    await sw.navigate('/mk/agent')
    expect(sw.pageCacheKeys().toSorted()).toEqual(['/mk', '/mk/saved'])
  })

  test('serves cached route shells and locale roots offline without adding entries', async () => {
    const source = await Bun.file(join(root, 'public/sw.template.js')).text()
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

  test('returns an offline 503 document when no shell is cached', async () => {
    const source = await Bun.file(join(root, 'public/sw.template.js')).text()
    const sw = createSwHarness(source)
    sw.setOnline(false)
    const response = await sw.navigate('/mk/somewhere')
    expect(response.status).toBe(503)
  })
})
