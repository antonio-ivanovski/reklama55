/* reklama55 service worker — generated into dist/client/sw.js by scripts/build-sw.mjs. */
/* global self, caches, fetch, Response, URL, AbortController */

const PRECACHE_ASSETS = /* __PRECACHE_ASSETS__ */ []
const PRECACHE_OPTIONAL_ASSETS = /* __PRECACHE_OPTIONAL_ASSETS__ */ []
const BUILD_REVISION = /* __BUILD_REVISION__ */ 'dev'

const CACHE_PREFIX = 'reklama55-'
const CACHE_VERSION = 'v3'
const SHELL_CACHE = CACHE_PREFIX + 'shell-' + CACHE_VERSION + '-' + BUILD_REVISION
const ASSETS_CACHE = CACHE_PREFIX + 'assets-' + CACHE_VERSION + '-' + BUILD_REVISION
const PAGES_CACHE = CACHE_PREFIX + 'pages-' + CACHE_VERSION + '-' + BUILD_REVISION
const VISUALS_CACHE = CACHE_PREFIX + 'visuals-' + CACHE_VERSION + '-' + BUILD_REVISION
const CURRENT_CACHES = [SHELL_CACHE, ASSETS_CACHE, PAGES_CACHE, VISUALS_CACHE]

const OFFLINE_URL = '/offline.html'
// Route shells are cached best-effort so /{locale}/saved and /{locale}/compare can boot offline.
const ROUTE_SHELLS = ['/mk', '/en', '/mk/saved', '/en/saved', '/mk/compare', '/en/compare']
// Only these exact, queryless route shells may be written to PAGES_CACHE from
// navigations. Dynamic routes (ads, search, account, agent, ...) stay network-only.
const NAVIGATION_CACHE_ALLOWLIST = [
  '/mk',
  '/mk/',
  '/en',
  '/en/',
  '/mk/saved',
  '/en/saved',
  '/mk/compare',
  '/en/compare',
]
const SHELL_FETCH_TIMEOUT_MS = 8000
const NAVIGATION_TIMEOUT_MS = 4000
const MAX_VISUALS_CACHE_ENTRIES = 160

function shellRouteKey(pathname) {
  if (NAVIGATION_CACHE_ALLOWLIST.indexOf(pathname) === -1) return null
  if (pathname === '/mk/') return '/mk'
  if (pathname === '/en/') return '/en'
  return pathname
}

function isCacheableNavigation(url) {
  return url.search === '' && shellRouteKey(url.pathname) !== null
}

function isBypassedUrl(url) {
  const pathname = url.pathname
  return (
    pathname === '/api' ||
    pathname.indexOf('/api/') === 0 ||
    pathname.indexOf('/_serverFn') === 0 ||
    pathname.indexOf('/cdn-cgi/') === 0 ||
    pathname.indexOf('/__') === 0 ||
    url.href.indexOf('/_serverFn') !== -1
  )
}

function isHtmlShellResponse(response) {
  if (!response || response.status !== 200 || !response.ok || response.redirected) return false
  const contentType = response.headers.get('content-type') || ''
  return contentType.toLowerCase().indexOf('text/html') !== -1
}

function isCacheableAssetResponse(response) {
  return Boolean(
    response &&
    response.status === 200 &&
    response.ok &&
    !response.redirected &&
    (response.type === 'basic' || response.type === 'default'),
  )
}

function isVisualAssetPath(pathname) {
  return pathname.indexOf('/illustrations/') === 0 || pathname.indexOf('/logos/') === 0
}

async function fetchWithTimeout(input, init, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let timer = null
  const timeoutPromise = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      if (controller) controller.abort()
      reject(new Error('Request timed out'))
    }, timeoutMs)
  })
  try {
    const requestInit = init ? Object.assign({}, init) : {}
    if (controller) requestInit.signal = controller.signal
    const requestPromise = (async function () {
      return await fetch(input, Object.keys(requestInit).length > 0 ? requestInit : undefined)
    })()
    return await Promise.race([requestPromise, timeoutPromise])
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

async function precacheUrl(cache, path, required) {
  try {
    const response = await fetchWithTimeout(
      path,
      { credentials: 'same-origin', cache: 'no-store' },
      SHELL_FETCH_TIMEOUT_MS,
    )
    if (!isCacheableAssetResponse(response)) {
      throw new Error('Precache response was not cacheable: ' + path)
    }
    await cache.put(path, response.clone())
  } catch (error) {
    if (required) throw error
  }
}

async function cacheStaticAssets() {
  const cache = await caches.open(ASSETS_CACHE)
  // Critical shell files must all succeed, otherwise install fails instead of
  // silently publishing a partial precache.
  await Promise.all(
    PRECACHE_ASSETS.map(function (path) {
      return precacheUrl(cache, path, true)
    }),
  )
  // Icons/manifest/favicon are useful offline but not required to boot the shell.
  await Promise.all(
    PRECACHE_OPTIONAL_ASSETS.map(function (path) {
      return precacheUrl(cache, path, false)
    }),
  )
}

async function cacheRouteShell(cache, path) {
  try {
    const response = await fetchWithTimeout(
      path,
      { credentials: 'same-origin', cache: 'no-store' },
      SHELL_FETCH_TIMEOUT_MS,
    )
    if (isHtmlShellResponse(response)) {
      await cache.put(path, response.clone())
    }
  } catch {
    // Best-effort: a missing route (404) or network error must not fail install/activate.
  }
}

async function cacheRouteShells() {
  const cache = await caches.open(SHELL_CACHE)
  await Promise.all(
    ROUTE_SHELLS.map(function (path) {
      return cacheRouteShell(cache, path)
    }),
  )
}

async function matchInCache(cacheName, key) {
  const cache = await caches.open(cacheName)
  return cache.match(key)
}

async function matchShell(path) {
  const fromPages = await matchInCache(PAGES_CACHE, path)
  if (fromPages) return fromPages
  return matchInCache(SHELL_CACHE, path)
}

async function trimCacheEntries(cache, maxEntries) {
  const keys = await cache.keys()
  if (keys.length <= maxEntries) return
  const excess = keys.length - maxEntries
  await Promise.all(
    keys.slice(0, excess).map(function (key) {
      return cache.delete(key)
    }),
  )
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    (async function () {
      await cacheStaticAssets()
      await cacheRouteShells()
      // Wait for the page to confirm an update before activating so active
      // forms/uploads/streams are not interrupted by an automatic switch.
    })(),
  )
})

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter(function (key) {
            return key.indexOf(CACHE_PREFIX) === 0 && CURRENT_CACHES.indexOf(key) === -1
          })
          .map(function (key) {
            return caches.delete(key)
          }),
      )
      await self.clients.claim()
      // Retry route shells so newly shipped routes (e.g. /mk/saved) get picked up.
      await cacheRouteShells()
    })(),
  )
})

self.addEventListener('message', function (event) {
  if (!event.data || event.data.type !== 'SKIP_WAITING') return
  const skipped = self.skipWaiting()
  if (typeof event.waitUntil === 'function') {
    event.waitUntil(skipped)
  }
})

async function handleNavigation(request, url) {
  const cacheKey = shellRouteKey(url.pathname)
  const cacheable = isCacheableNavigation(url)
  try {
    const response = await fetchWithTimeout(request, null, NAVIGATION_TIMEOUT_MS)
    if (cacheable && cacheKey && isHtmlShellResponse(response)) {
      const cache = await caches.open(PAGES_CACHE)
      await cache.put(cacheKey, response.clone())
    }
    return response
  } catch {
    // Offline (or a stalled navigation timed out): allowlisted shells (with or
    // without a query string, e.g. /mk/saved?tab=searches) fall back to their
    // cached route shell, checking the navigation cache before the install shell.
    if (cacheKey) {
      const cachedShell = await matchShell(cacheKey)
      if (cachedShell) return cachedShell
    }
    // Other routes boot the cached locale root shell; they are never cached.
    const localeRoot = url.pathname === '/en' || url.pathname.indexOf('/en/') === 0 ? '/en' : '/mk'
    const localeShell = await matchShell(localeRoot)
    if (localeShell) return localeShell
    const mkShell = await matchShell('/mk')
    if (mkShell) return mkShell
    const offline = await matchInCache(ASSETS_CACHE, OFFLINE_URL)
    if (offline) return offline
    return new Response(
      '<!doctype html><html lang="mk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Офлајн · reklama55</title></head><body style="margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#F2F4EF;color:#101417;font-family:system-ui,sans-serif"><main style="max-width:420px;background:#fff;border:2px solid #101417;border-radius:24px;padding:28px 24px;box-shadow:6px 6px 0 0 #101417"><h1 style="margin:0;font-size:24px">Нема интернет врска</h1><p style="margin:10px 0 0;color:#5B6562;line-height:1.55">You are offline. Check your connection and try again.</p><button type="button" onclick="location.reload()" style="margin-top:20px;min-height:46px;padding:0 22px;border:0;border-radius:999px;background:#1F49FF;color:#fff;font-weight:800;font-size:15px">Обиди се повторно / Try again</button></main></body></html>',
      { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } },
    )
  }
}

function isStaticAsset(url, request) {
  const pathname = url.pathname
  if (
    pathname.indexOf('/assets/') === 0 ||
    pathname.indexOf('/icons/') === 0 ||
    pathname.indexOf('/illustrations/') === 0 ||
    pathname.indexOf('/logos/') === 0 ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/favicon.svg' ||
    pathname === OFFLINE_URL
  ) {
    return true
  }
  return (
    request.destination === 'font' ||
    request.destination === 'script' ||
    request.destination === 'style'
  )
}

async function handleStaticAsset(request, url) {
  const cacheName = isVisualAssetPath(url.pathname) ? VISUALS_CACHE : ASSETS_CACHE
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)
  if (cached) return cached
  try {
    const response = await fetch(request)
    if (isCacheableAssetResponse(response)) {
      await cache.put(request, response.clone())
      if (cacheName === VISUALS_CACHE) {
        await trimCacheEntries(cache, MAX_VISUALS_CACHE_ENTRIES)
      }
    }
    return response
  } catch (error) {
    const fallback = await cache.match(request)
    if (fallback) return fallback
    throw error
  }
}

self.addEventListener('fetch', function (event) {
  const request = event.request
  if (request.method !== 'GET') return

  let url
  try {
    url = new URL(request.url)
  } catch {
    return
  }
  if (url.origin !== self.location.origin) return
  if (isBypassedUrl(url)) return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request, url))
    return
  }

  if (isStaticAsset(url, request)) {
    event.respondWith(handleStaticAsset(request, url))
    return
  }

  // Everything else (RSC/data JSON, server fn .data requests, etc.) is network-only.
})
