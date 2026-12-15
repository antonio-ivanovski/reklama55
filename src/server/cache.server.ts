interface MemoryEntry {
  value: unknown
  expiresAt: number
}

const memoryCache = new Map<string, MemoryEntry>()

type CacheStorageWithDefault = CacheStorage & { default?: Cache }

function getEdgeCache(): Cache | null {
  const storage = (globalThis as { caches?: CacheStorageWithDefault }).caches
  return storage?.default ?? null
}

async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function clearMemoryCache(): void {
  memoryCache.clear()
}

/**
 * Small JSON cache over the Workers Cache API. Falls back to an isolate-local
 * Map when the Cache API is unavailable (e.g. unit tests). Never pass secrets
 * or authenticated responses through this helper.
 */
export async function cachedJson<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<T> {
  const edgeCache = getEdgeCache()
  const cacheUrl = edgeCache ? `https://cache.reklama55.internal/${await hashKey(key)}` : null

  if (edgeCache && cacheUrl) {
    try {
      const hit = await edgeCache.match(cacheUrl)
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- entry was written by this helper from JSON-serializable T
      if (hit) return (await hit.json()) as T
    } catch {
      // A corrupted cache entry should never break the request; reload below.
    }
  }

  const now = Date.now()
  const memoryHit = memoryCache.get(key)
  if (!edgeCache && memoryHit && memoryHit.expiresAt > now) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- entry was stored by this helper under the same key
    return memoryHit.value as T
  }

  const value = await load()

  if (edgeCache && cacheUrl) {
    try {
      const response = new Response(JSON.stringify(value), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': `public, max-age=${Math.max(60, Math.floor(ttlSeconds))}`,
        },
      })
      await edgeCache.put(cacheUrl, response)
    } catch {
      // Caching is best-effort.
    }
  } else {
    memoryCache.set(key, { value, expiresAt: now + ttlSeconds * 1000 })
  }

  return value
}
