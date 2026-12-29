import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { SellerAdPreview, SellerProfile } from '#/lib/domain'
import { apiApp } from '#/server/api/app'
import { buildSellerSitemapXml, buildSitemapIndexXml } from '#/server/api/sitemap'
import { clearMemoryCache } from '#/server/cache.server'
import { isIndexNowPathAllowed } from '#/server/indexnow.server'
import { createAccountSession } from '#/server/services/account-session.server'
import { AccountServiceError } from '#/server/services/account.server'
import {
  SELLER_DISCOVERY_FRESH_MS,
  SELLER_DISCOVERY_MAX_PROFILES,
  SELLER_DISCOVERY_REFRESH_INTERVAL_MS,
  getAccountSellerIndexingState,
  hasSellerSitemapEntries,
  isSellerProfileIndexable,
  loadSellerSitemapGroups,
  refreshSellerDiscoveryProfiles,
  setAccountSellerIndexingState,
  type RefreshSellerDiscoveryOptions,
} from '#/server/services/seller-discovery.server'

const MIGRATION_SQL = [
  '0001_account_sessions.sql',
  '0005_sitemap_indexnow.sql',
  '0006_indexnow_pending.sql',
  '0009_seller_discovery.sql',
]
  .map((file) => readFileSync(join(import.meta.dir, '..', 'migrations', file), 'utf8'))
  .join('\n')
const originalFetch = globalThis.fetch
const cleanups: Array<() => void> = []

type SqlBinding = string | number | null

class SqliteStatement {
  private readonly db: Database
  private readonly sql: string
  private readonly bindings: SqlBinding[]

  constructor(db: Database, sql: string, bindings: SqlBinding[] = []) {
    this.db = db
    this.sql = sql
    this.bindings = bindings
  }

  bind(...values: SqlBinding[]): SqliteStatement {
    return new SqliteStatement(this.db, this.sql, values)
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.db.query(this.sql).get(...this.bindings) as Record<string, unknown> | null
    if (!row) return null
    return (column ? row[column] : row) as T
  }

  async all<T>(): Promise<D1Result<T>> {
    const results = this.db.query(this.sql).all(...this.bindings) as T[]
    return { results, success: true, meta: {} } as unknown as D1Result<T>
  }

  async run(): Promise<D1Result> {
    const result = this.db.query(this.sql).run(...this.bindings)
    return {
      results: [],
      success: true,
      meta: { changes: result.changes, last_row_id: Number(result.lastInsertRowid) },
    } as unknown as D1Result
  }
}

function createTestDb(): D1Database {
  const raw = new Database(':memory:')
  raw.exec(MIGRATION_SQL)
  cleanups.push(() => raw.close())
  const adapter = {
    prepare: (sql: string) => new SqliteStatement(raw, sql),
    batch: async (statements: SqliteStatement[]) => {
      const results: D1Result[] = []
      for (const statement of statements) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- sequential D1 batch semantics
        results.push(await statement.run())
      }
      return results
    },
  }
  return adapter as unknown as D1Database
}

function makeEnv(db: D1Database, extra: Record<string, unknown> = {}): Env {
  return { DB: db, ...extra } as unknown as Env
}

function makeAd(id: number): SellerAdPreview {
  return {
    id,
    title: `Listing ${id}`,
    price: { kind: 'fixed', amount: 100, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    cityName: 'Skopje',
    categoryName: 'Parts',
    dateLabel: 'today',
    isCompany: false,
  }
}

function makeProfile(id: number, adIds: number[]): SellerProfile {
  return {
    id,
    name: 'Test Seller',
    city: 'Skopje',
    municipality: null,
    address: null,
    description: null,
    slogan: null,
    phone: null,
    email: null,
    website: null,
    facebook: null,
    youtube: null,
    instagram: null,
    tiktok: null,
    logoUrl: null,
    coverUrl: null,
    isVerified: true,
    isPremium: true,
    isCompany: false,
    onViber: false,
    onWhatsapp: false,
    categories: [],
    totalAds: adIds.length,
    ads: adIds.map(makeAd),
  }
}

function captureNotify(): {
  calls: Array<{ paths: string[]; now: number | undefined }>
  notify: NonNullable<RefreshSellerDiscoveryOptions['notify']>
} {
  const calls: Array<{ paths: string[]; now: number | undefined }> = []
  const notify: NonNullable<RefreshSellerDiscoveryOptions['notify']> = async (
    _env,
    paths,
    options,
  ) => {
    calls.push({ paths: [...paths], now: options?.now })
    return 'submitted'
  }
  return { calls, notify }
}

async function expectAccountError(
  promise: Promise<unknown>,
  code: string,
  status: number,
): Promise<void> {
  try {
    await promise
    throw new Error('expected AccountServiceError')
  } catch (error) {
    expect(error).toBeInstanceOf(AccountServiceError)
    if (!(error instanceof AccountServiceError)) return
    expect(error.code).toBe(code as AccountServiceError['code'])
    expect(error.status).toBe(status)
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockSellerProfileFetch(adIds: number[], sellerId: number): void {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      )
      if (url.pathname.endsWith('/GetCategories') || url.pathname.endsWith('/GetCities')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.endsWith('/GetPremiumUserInfo')) {
        const requested = Number(url.searchParams.get('id'))
        if (requested !== sellerId) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        return jsonResponse({
          status: true,
          errorCode: 200,
          id: sellerId,
          name: 'Auto Shop',
          city: 'Скопје',
          totalAds: adIds.length,
          values: adIds.map((id) => ({
            adId: id,
            date: 'Денес',
            time: '09:18',
            mainImage: '',
            images: [],
            multipleImages: false,
            adTitle: `Оглас ${id}`,
            price: '100 €',
            isCompany: false,
            city: 'Скопје',
            category: 'Делови',
          })),
        })
      }
      if (url.pathname.includes('/GetAdById/')) {
        return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
      }
      throw new Error(`unexpected fetch: ${url.toString()}`)
    },
    { preconnect: () => undefined },
  ) as typeof fetch
}

async function apiRequest(
  env: Env,
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  const request = new Request(`https://reklama55.test${path}`, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: init.body } : {}),
  })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return await apiApp.fetch(request, env)
}

beforeEach(() => {
  clearMemoryCache()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
  for (const cleanup of cleanups.splice(0)) cleanup()
})

describe('profile-level seller discovery', () => {
  test('enables a profile, seeds the snapshot and submits the profile URLs', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const profile = makeProfile(1174968, [101, 102, 103, 104])
    const { calls, notify } = captureNotify()

    const state = await setAccountSellerIndexingState(env, 1174968, true, {
      now,
      loadProfile: async () => profile,
      notify,
    })

    expect(state).toEqual({
      available: true,
      enabled: true,
      sellerId: 1174968,
      adsCount: 4,
      lastSyncedAt: now,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.paths).toEqual(['/mk/seller/1174968', '/en/seller/1174968'])
    expect(calls[0]?.now).toBe(now)

    const profileRow = await db
      .prepare(
        'SELECT seller_id, user_id, ads_count, synced_at FROM seller_discovery_profiles WHERE seller_id = ?',
      )
      .bind(1174968)
      .first<{ seller_id: number; user_id: number; ads_count: number; synced_at: number }>()
    expect(profileRow).toEqual({
      seller_id: 1174968,
      user_id: 1174968,
      ads_count: 4,
      synced_at: now,
    })
    const adRows = await db
      .prepare('SELECT ad_id FROM seller_discovery_ads WHERE seller_id = ? ORDER BY ad_id DESC')
      .bind(1174968)
      .all<{ ad_id: number }>()
    expect(adRows.results.map((row) => row.ad_id)).toEqual([104, 103, 102, 101])
    expect(await isSellerProfileIndexable(1174968, env)).toBe(true)
    expect(await isSellerProfileIndexable(999, env)).toBe(false)
    expect(await getAccountSellerIndexingState(env, 1174968, { profile })).toMatchObject({
      available: true,
      enabled: true,
      adsCount: 4,
    })
  })

  test('disables a profile and removes its snapshot and sitemap entry', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const profile = makeProfile(1174968, [101, 102])
    const { calls, notify } = captureNotify()

    await setAccountSellerIndexingState(env, 1174968, true, {
      now,
      loadProfile: async () => profile,
      notify,
    })
    const disabled = await setAccountSellerIndexingState(env, 1174968, false, {
      now: now + 1_000,
      loadProfile: async () => profile,
      notify,
    })

    expect(disabled).toMatchObject({ available: true, enabled: false, lastSyncedAt: null })
    expect(await isSellerProfileIndexable(1174968, env)).toBe(false)
    expect(await loadSellerSitemapGroups(env, now + 2_000)).toEqual([])
    const rows = await db
      .prepare('SELECT count(*) AS count FROM seller_discovery_ads WHERE seller_id = ?')
      .bind(1174968)
      .first<{ count: number }>()
    expect(rows?.count).toBe(0)
    expect(calls.at(-1)?.paths).toEqual(['/mk/seller/1174968', '/en/seller/1174968'])
  })

  test('rejects missing public profiles and the global profile cap', async () => {
    const db = createTestDb()
    const env = makeEnv(db)

    await expectAccountError(
      setAccountSellerIndexingState(env, 42, true, {
        loadProfile: async () => null,
        notify: captureNotify().notify,
      }),
      'SELLER_INDEXING_UNAVAILABLE',
      409,
    )

    const insert = db.prepare(
      'INSERT INTO seller_discovery_profiles (seller_id, user_id, enabled_at) VALUES (?, ?, ?)',
    )
    await Promise.all(
      Array.from({ length: SELLER_DISCOVERY_MAX_PROFILES }, (_, index) =>
        insert.bind(10_000 + index, 10_000 + index, 1).run(),
      ),
    )
    await expectAccountError(
      setAccountSellerIndexingState(env, 42, true, {
        loadProfile: async () => makeProfile(42, [1, 2, 3]),
        notify: captureNotify().notify,
      }),
      'SELLER_INDEXING_LIMIT_REACHED',
      429,
    )
  })

  test('refreshes due profiles, submits only new ads and is bounded/fair', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const start = Date.UTC(2026, 11, 29, 10)
    const first = captureNotify()
    await setAccountSellerIndexingState(env, 501, true, {
      now: start,
      loadProfile: async () => makeProfile(501, [101, 102]),
      notify: first.notify,
    })

    const dueNow = start + SELLER_DISCOVERY_REFRESH_INTERVAL_MS + 1
    const refreshed = captureNotify()
    const summary = await refreshSellerDiscoveryProfiles(env, {
      now: dueNow,
      loadProfile: async () => makeProfile(501, [101, 102, 103]),
      notify: refreshed.notify,
    })
    expect(summary).toEqual({ attempted: 1, refreshed: 1, failed: 0 })
    expect(refreshed.calls).toHaveLength(1)
    expect(refreshed.calls[0]?.paths).toEqual([
      '/mk/seller/501',
      '/en/seller/501',
      '/mk/ad/103',
      '/en/ad/103',
    ])
    const snapshot = await db
      .prepare('SELECT ad_id FROM seller_discovery_ads WHERE seller_id = ? ORDER BY ad_id')
      .bind(501)
      .all<{ ad_id: number }>()
    expect(snapshot.results.map((row) => row.ad_id)).toEqual([101, 102, 103])

    const tooSoon = await refreshSellerDiscoveryProfiles(env, {
      now: dueNow + 1,
      loadProfile: async () => makeProfile(501, [101, 102, 103, 104]),
      notify: refreshed.notify,
    })
    expect(tooSoon).toEqual({ attempted: 0, refreshed: 0, failed: 0 })
  })

  test('failed refreshes are marked attempted without losing the snapshot', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const start = Date.UTC(2026, 11, 29, 10)
    await setAccountSellerIndexingState(env, 601, true, {
      now: start,
      loadProfile: async () => makeProfile(601, [201, 202]),
      notify: captureNotify().notify,
    })

    const dueNow = start + SELLER_DISCOVERY_REFRESH_INTERVAL_MS + 1
    const errorSpy = console.error
    console.error = () => undefined
    try {
      const summary = await refreshSellerDiscoveryProfiles(env, {
        now: dueNow,
        loadProfile: async () => {
          throw new Error('upstream down')
        },
        notify: captureNotify().notify,
      })
      expect(summary).toEqual({ attempted: 1, refreshed: 0, failed: 1 })
    } finally {
      console.error = errorSpy
    }
    const snapshot = await db
      .prepare('SELECT ad_id FROM seller_discovery_ads WHERE seller_id = ? ORDER BY ad_id')
      .bind(601)
      .all<{ ad_id: number }>()
    expect(snapshot.results.map((row) => row.ad_id)).toEqual([201, 202])
    const profile = await db
      .prepare('SELECT attempted_at, synced_at FROM seller_discovery_profiles WHERE seller_id = ?')
      .bind(601)
      .first<{ attempted_at: number; synced_at: number }>()
    expect(profile?.attempted_at).toBe(dueNow)
    expect(profile?.synced_at).toBe(start)
  })

  test('builds the seller sitemap, includes it in the index and expires stale snapshots', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    await setAccountSellerIndexingState(env, 702, true, {
      now,
      loadProfile: async () => makeProfile(702, [301, 302]),
      notify: captureNotify().notify,
    })

    const groups = await loadSellerSitemapGroups(env, now + 1_000)
    expect(groups).toEqual([{ sellerId: 702, adIds: [302, 301] }])
    expect(await hasSellerSitemapEntries(env, now + 1_000)).toBe(true)
    const staleNow = now + SELLER_DISCOVERY_FRESH_MS + 1
    expect(await loadSellerSitemapGroups(env, staleNow)).toEqual([])
    expect(await hasSellerSitemapEntries(env, staleNow)).toBe(false)

    const xml = buildSellerSitemapXml('https://reklama55.test', groups)
    expect(xml.match(/<url>/g)?.length).toBe(6)
    expect(xml).toContain('<loc>https://reklama55.test/mk/seller/702</loc>')
    expect(xml).toContain('<loc>https://reklama55.test/en/ad/301</loc>')
    const index = buildSitemapIndexXml('https://reklama55.test', {
      includeSellers: true,
      includeAds: true,
    })
    expect(index).toContain('https://reklama55.test/sitemap-sellers.xml')
    expect(index).toContain('https://reklama55.test/sitemap-ads.xml')

    const response = await apiRequest(env, '/sitemap-sellers.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    expect(await response.text()).toContain('/mk/seller/702</loc>')
    const indexResponse = await apiRequest(env, '/sitemap.xml')
    expect(await indexResponse.text()).toContain('/sitemap-sellers.xml')
  })

  test('caps snapshots after sorting newest first', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const profile = makeProfile(
      801,
      Array.from({ length: 1_200 }, (_, index) => index + 1),
    )
    await setAccountSellerIndexingState(env, 801, true, {
      now,
      loadProfile: async () => profile,
      notify: captureNotify().notify,
    })
    const bounds = await db
      .prepare(
        'SELECT count(*) AS count, min(ad_id) AS min_id, max(ad_id) AS max_id FROM seller_discovery_ads WHERE seller_id = ?',
      )
      .bind(801)
      .first<{ count: number; min_id: number; max_id: number }>()
    expect(bounds).toEqual({ count: 1_000, min_id: 201, max_id: 1_200 })
  })

  test('splits the seller sitemap ad budget fairly and keeps every profile pair', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const digits =
      '(SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)'
    const profileInsert = db.prepare(
      `INSERT INTO seller_discovery_profiles
         (seller_id, user_id, enabled_at, attempted_at, synced_at, ads_count)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    const sellerIds = Array.from({ length: 20 }, (_, index) => 1_000 + index)
    await Promise.all(
      sellerIds.map((sellerId, index) =>
        profileInsert.bind(sellerId, sellerId, now - index, now, now, 600).run(),
      ),
    )
    await Promise.all(
      sellerIds.map((sellerId) =>
        db
          .prepare(
            `WITH digits(n) AS ${digits},
                  nums(n) AS (
                    SELECT a.n * 100 + b.n * 10 + c.n AS n
                    FROM digits a, digits b, digits c
                  )
             INSERT INTO seller_discovery_ads (seller_id, ad_id, seen_at)
             SELECT ?, n + 1, ? FROM nums WHERE n < 600`,
          )
          .bind(sellerId, now)
          .run(),
      ),
    )

    const groups = await loadSellerSitemapGroups(env, now + 1_000)
    expect(groups).toHaveLength(20)
    expect(groups.every((group) => group.adIds.length === 500)).toBe(true)
    expect(groups.reduce((total, group) => total + group.adIds.length, 0)).toBe(10_000)
    const xml = buildSellerSitemapXml('https://reklama55.test', groups)
    for (const sellerId of sellerIds) {
      expect(xml).toContain(`/mk/seller/${sellerId}</loc>`)
      expect(xml).toContain(`/en/seller/${sellerId}</loc>`)
    }
  })

  test('allows only canonical seller paths in IndexNow', () => {
    expect(isIndexNowPathAllowed('/mk/seller/1174968')).toBe(true)
    expect(isIndexNowPathAllowed('/en/seller/1174968')).toBe(true)
    expect(isIndexNowPathAllowed('/mk/seller/0')).toBe(false)
    expect(isIndexNowPathAllowed('/mk/seller/1/edit')).toBe(false)
    expect(isIndexNowPathAllowed('/mk/seller/1?x=1')).toBe(false)
  })
})

describe('seller indexing account BFF', () => {
  test('requires session and CSRF and toggles the profile setting', async () => {
    const db = createTestDb()
    const env = makeEnv(db, {
      UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
      RATE_LIMITER: { limit: async () => ({ success: true }) },
      AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    })
    const created = await createAccountSession(env, {
      userId: 1174968,
      token: 'upstream-token-1',
    })
    const cookie = created.setCookie.split(';')[0]!
    mockSellerProfileFetch([101, 102], 1174968)
    const mutationHeaders = {
      Cookie: cookie,
      Origin: 'https://reklama55.test',
      'x-r5-csrf': '1',
      'Content-Type': 'application/json',
    }

    const unauthenticated = await apiRequest(env, '/api/v1/account/profile/indexing', {
      method: 'POST',
      headers: {
        Origin: 'https://reklama55.test',
        'x-r5-csrf': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: true }),
    })
    expect(unauthenticated.status).toBe(401)

    const missingCsrf = await apiRequest(env, '/api/v1/account/profile/indexing', {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: 'https://reklama55.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: true }),
    })
    expect(missingCsrf.status).toBe(403)

    const initial = await apiRequest(env, '/api/v1/account/profile/indexing', {
      headers: { Cookie: cookie },
    })
    expect(initial.status).toBe(200)
    expect(await initial.json()).toMatchObject({
      indexing: { available: true, enabled: false, sellerId: 1174968 },
    })

    const enabled = await apiRequest(env, '/api/v1/account/profile/indexing', {
      method: 'POST',
      headers: mutationHeaders,
      body: JSON.stringify({ enabled: true }),
    })
    expect(enabled.status).toBe(200)
    expect(await enabled.json()).toMatchObject({
      indexing: { available: true, enabled: true, sellerId: 1174968, adsCount: 2 },
    })

    const after = await apiRequest(env, '/api/v1/account/profile/indexing', {
      headers: { Cookie: cookie },
    })
    expect(await after.json()).toMatchObject({
      indexing: { available: true, enabled: true, adsCount: 2 },
    })

    const invalid = await apiRequest(env, '/api/v1/account/profile/indexing', {
      method: 'POST',
      headers: mutationHeaders,
      body: JSON.stringify({ enabled: 'yes' }),
    })
    expect(invalid.status).toBe(400)
  })
})
