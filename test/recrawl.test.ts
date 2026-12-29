import { Database } from 'bun:sqlite'
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { apiApp } from '#/server/api/app'
import { clearMemoryCache } from '#/server/cache.server'
import { createAccountSession } from '#/server/services/account-session.server'
import { AccountServiceError, type AccountServiceErrorCode } from '#/server/services/account.server'
import {
  RECRAWL_MAX_OPEN_PER_ACCOUNT,
  RECRAWL_MAX_OPEN_TOTAL,
  RECRAWL_MAX_ROWS,
  RECRAWL_PENDING_TTL_MS,
  RECRAWL_RETENTION_MS,
  cleanupRecrawlRequests,
  loadAdRecrawlStates,
  requestAdRecrawl,
  type RequestAdRecrawlOptions,
} from '#/server/services/recrawl.server'

const ORIGIN = 'https://reklama55.org'
const KEY = 'recrawl-test-key-2026'
const MIGRATION_SQL = [
  '0001_account_sessions.sql',
  '0005_sitemap_indexnow.sql',
  '0006_indexnow_pending.sql',
  '0007_ad_recrawl_requests.sql',
  '0008_ad_recrawl_requests_owner_scope.sql',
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
  return { prepare: (sql: string) => new SqliteStatement(raw, sql) } as unknown as D1Database
}

function makeEnv(db: D1Database, extra: Record<string, unknown> = {}): Env {
  return { DB: db, ...extra } as unknown as Env
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface UpstreamOptions {
  owned?: boolean
  live?: boolean
  ownedIds?: readonly number[]
  liveIds?: readonly number[]
}

function mockUpstream(upstreamOptions: UpstreamOptions = {}): string[] {
  const calls: string[] = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL): Promise<Response> => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      )
      calls.push(url.pathname)
      if (url.pathname.endsWith('/GetCategories') || url.pathname.endsWith('/GetCities')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.endsWith('/GetAdForEdit')) {
        const id = Number(url.searchParams.get('id'))
        const owned =
          upstreamOptions.owned !== false &&
          (upstreamOptions.ownedIds === undefined || upstreamOptions.ownedIds.includes(id))
        if (!owned) return jsonResponse({ status: true, values: [] })
        return jsonResponse({
          status: true,
          values: [
            {
              id,
              adType: 1,
              isTrade: false,
              isNew: false,
              isSuggestPrice: false,
              showDDV: false,
              cargoReady: false,
              adProperties: [],
              adTitle: 'Test listing',
              adDescription: 'A description',
              adPrice: '100',
              adCurrency: 0,
              adYoutubeLink: '',
              filelist: [],
              headfile: '',
              adCity: 1,
              opstina: 1,
              lat: 0,
              lng: 0,
              categoryId: 24,
            },
          ],
        })
      }
      if (url.pathname.includes('/GetAdById/')) {
        const id = Number(url.pathname.split('/').at(-1))
        const live =
          upstreamOptions.live !== false &&
          (upstreamOptions.liveIds === undefined || upstreamOptions.liveIds.includes(id))
        if (!live) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        return jsonResponse({
          status: true,
          values: [
            {
              adId: id,
              title: 'Test listing',
              price: '100',
              currencyType: 'МКД',
              fullCityText: 'Скопје',
              fullCategoryName: 'Делови',
              description: 'A description',
              mainImage: '',
              largeImageList: [],
              smallImageList: [],
              adProperties: [],
            },
          ],
          userDetails: [],
        })
      }
      if (url.pathname.endsWith('/MyAdsList')) {
        return jsonResponse({
          status: true,
          totalPages: 1,
          totalAds: 1,
          values: [
            {
              id: 501,
              title: 'Test listing',
              price: 100,
              priceWithoutDiscount: 100,
              showPriceDropIcon: false,
              showMessageIcon: false,
              showStatisticIcon: false,
              messagesNumber: 0,
              mainImage: '',
              images: [],
              currencyType: 'EUR',
              createdDateString: 'today',
              isApproved: true,
            },
          ],
        })
      }
      if (url.pathname.endsWith('/StatisticWidget')) {
        return jsonResponse({ status: true, values: [] })
      }
      throw new Error(`unexpected upstream fetch: ${url.toString()}`)
    },
    { preconnect: () => undefined },
  ) as typeof fetch
  return calls
}

function captureIndexNow(status = 200): {
  calls: Array<Record<string, unknown>>
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
} {
  const calls: Array<Record<string, unknown>> = []
  return {
    calls,
    fetchImpl: async (_input, init) => {
      const body = typeof init?.body === 'string' ? init.body : '{}'
      calls.push(JSON.parse(body) as Record<string, unknown>)
      return new Response(null, { status })
    },
  }
}

function options(
  now: number,
  fetchImpl?: RequestAdRecrawlOptions['fetchImpl'],
): RequestAdRecrawlOptions {
  return {
    canonicalOrigin: ORIGIN,
    now,
    ...(fetchImpl ? { fetchImpl } : {}),
  }
}

async function expectAccountError(
  promise: Promise<unknown>,
  code: AccountServiceErrorCode,
  status: number,
): Promise<void> {
  try {
    await promise
    throw new Error('expected AccountServiceError')
  } catch (error) {
    expect(error).toBeInstanceOf(AccountServiceError)
    if (!(error instanceof AccountServiceError)) return
    expect(error.code).toBe(code)
    expect(error.status).toBe(status)
  }
}

beforeEach(() => {
  clearMemoryCache()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
  for (const cleanup of cleanups.splice(0)) cleanup()
})

describe('owner recrawl requests', () => {
  test('submits both language URLs, stores the request and exposes pending state', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    mockUpstream()
    const indexNow = captureIndexNow(200)
    const now = Date.UTC(2026, 11, 29, 10)

    const result = await requestAdRecrawl(
      env,
      { token: 'token-1', userId: 7 },
      501,
      options(now, indexNow.fetchImpl),
    )

    expect(result).toEqual({
      ok: true,
      adId: 501,
      requestedAt: now,
      indexNow: 'submitted',
    })
    expect(indexNow.calls).toHaveLength(1)
    expect(indexNow.calls[0]?.urlList).toEqual([`${ORIGIN}/mk/ad/501`, `${ORIGIN}/en/ad/501`])

    const row = await db
      .prepare(
        'SELECT ad_id, user_id, requested_at, completed_at, index_now_result FROM ad_recrawl_requests',
      )
      .first<{
        ad_id: number
        user_id: number
        requested_at: number
        completed_at: number | null
        index_now_result: string
      }>()
    expect(row).toEqual({
      ad_id: 501,
      user_id: 7,
      requested_at: now,
      completed_at: null,
      index_now_result: 'submitted',
    })
    expect(await loadAdRecrawlStates(env, [501], 7, now)).toEqual({
      501: { requestedAt: now, pending: true, cooldown: true },
    })
    const later = now + 8 * 24 * 60 * 60 * 1000
    expect(await loadAdRecrawlStates(env, [501], 7, later)).toEqual({
      501: { requestedAt: now, pending: true, cooldown: false },
    })
    expect(await loadAdRecrawlStates(env, [501], 8, now)).toEqual({})
  })

  test('returns the same 404 for non-owned ads and non-live ads without writing', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const now = Date.UTC(2026, 11, 29, 10)
    const indexNow = captureIndexNow(200)

    mockUpstream({ owned: false })
    await expectAccountError(
      requestAdRecrawl(env, { token: 'token-1', userId: 7 }, 501, options(now, indexNow.fetchImpl)),
      'RECRAWL_NOT_FOUND',
      404,
    )

    clearMemoryCache()
    mockUpstream({ live: false })
    await expectAccountError(
      requestAdRecrawl(env, { token: 'token-1', userId: 7 }, 501, options(now, indexNow.fetchImpl)),
      'RECRAWL_NOT_FOUND',
      404,
    )

    expect(indexNow.calls).toHaveLength(0)
    const count = await db
      .prepare('SELECT count(*) AS count FROM ad_recrawl_requests')
      .first<{ count: number }>()
    expect(count?.count).toBe(0)
  })

  test('enforces one open request, the cooldown and the partial unique index', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    mockUpstream()
    const now = Date.UTC(2026, 11, 29, 10)
    const indexNow = captureIndexNow(200)
    const session = { token: 'token-1', userId: 7 }

    await requestAdRecrawl(env, session, 501, options(now, indexNow.fetchImpl))
    await expectAccountError(
      requestAdRecrawl(env, session, 501, options(now + 1_000, indexNow.fetchImpl)),
      'RECRAWL_ALREADY_OPEN',
      409,
    )

    await db
      .prepare('UPDATE ad_recrawl_requests SET completed_at = ? WHERE ad_id = ?')
      .bind(now + 2_000, 501)
      .run()
    await expectAccountError(
      requestAdRecrawl(env, session, 501, options(now + 3_000, indexNow.fetchImpl)),
      'RECRAWL_COOLDOWN',
      409,
    )

    const later = now + 8 * 24 * 60 * 60 * 1000
    const again = await requestAdRecrawl(env, session, 501, options(later, indexNow.fetchImpl))
    expect(again.indexNow).toBe('submitted')
    const count = await db
      .prepare('SELECT count(*) AS count FROM ad_recrawl_requests WHERE ad_id = ?')
      .bind(501)
      .first<{ count: number }>()
    expect(count?.count).toBe(2)
  })

  test('caps open requests per account and globally with distinct error codes', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const now = Date.UTC(2026, 11, 29, 10)
    const indexNow = captureIndexNow(200)

    const insert = db.prepare(
      `INSERT INTO ad_recrawl_requests (ad_id, user_id, requested_at) VALUES (?, ?, ?)`,
    )
    await Promise.all(
      Array.from({ length: RECRAWL_MAX_OPEN_PER_ACCOUNT }, (_, index) =>
        insert.bind(1000 + index, 7, now - 1_000).run(),
      ),
    )
    mockUpstream()
    await expectAccountError(
      requestAdRecrawl(env, { token: 'token-1', userId: 7 }, 501, options(now, indexNow.fetchImpl)),
      'RECRAWL_LIMIT_REACHED',
      429,
    )

    const otherDb = createTestDb()
    const otherEnv = makeEnv(otherDb, { INDEXNOW_KEY: KEY })
    const insertOther = otherDb.prepare(
      `INSERT INTO ad_recrawl_requests (ad_id, user_id, requested_at) VALUES (?, ?, ?)`,
    )
    await Promise.all(
      Array.from({ length: RECRAWL_MAX_OPEN_TOTAL }, (_, index) =>
        insertOther.bind(2000 + index, 100 + index, now - 1_000).run(),
      ),
    )
    await expectAccountError(
      requestAdRecrawl(
        otherEnv,
        { token: 'token-1', userId: 8 },
        502,
        options(now, indexNow.fetchImpl),
      ),
      'RECRAWL_QUEUE_FULL',
      429,
    )
    expect(indexNow.calls).toHaveLength(0)
  })

  test('maps IndexNow outcomes and keeps the manual review row for every outcome', async () => {
    const now = Date.UTC(2026, 11, 29, 10)
    mockUpstream()
    const session = { token: 'token-1', userId: 7 }

    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const failing = captureIndexNow(503)
    const failed = await requestAdRecrawl(env, session, 501, options(now, failing.fetchImpl))
    expect(failed.indexNow).toBe('queued')
    const pending = await db
      .prepare('SELECT url FROM indexnow_pending ORDER BY url')
      .all<{ url: string }>()
    expect(pending.results.map((row) => row.url)).toEqual([
      `${ORIGIN}/en/ad/501`,
      `${ORIGIN}/mk/ad/501`,
    ])

    const throttledDb = createTestDb()
    const throttledEnv = makeEnv(throttledDb, { INDEXNOW_KEY: KEY })
    await throttledDb
      .prepare('INSERT INTO indexnow_state (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('last_submission_at', String(now - 1_000), now - 1_000)
      .run()
    const payload = captureIndexNow(200)
    const throttled = await requestAdRecrawl(
      throttledEnv,
      session,
      502,
      options(now, payload.fetchImpl),
    )
    expect(throttled.indexNow).toBe('queued')
    expect(payload.calls).toHaveLength(0)
    const pendingThrottled = await throttledDb
      .prepare('SELECT count(*) AS count FROM indexnow_pending')
      .first<{ count: number }>()
    expect(pendingThrottled?.count).toBe(2)

    const dedupedDb = createTestDb()
    const dedupedEnv = makeEnv(dedupedDb, { INDEXNOW_KEY: KEY })
    await Promise.all(
      ['mk', 'en'].map((locale) =>
        dedupedDb
          .prepare('INSERT INTO indexnow_dedupe (url, last_submitted_at) VALUES (?, ?)')
          .bind(`${ORIGIN}/${locale}/ad/503`, now - 1_000)
          .run(),
      ),
    )
    const deduped = await requestAdRecrawl(
      dedupedEnv,
      session,
      503,
      options(now, payload.fetchImpl),
    )
    expect(deduped.indexNow).toBe('deduped')

    const disabledEnv = makeEnv(createTestDb())
    const disabled = await requestAdRecrawl(disabledEnv, session, 504, options(now))
    expect(disabled.indexNow).toBe('unavailable')
    const disabledRow = await disabledEnv.DB.prepare(
      'SELECT index_now_result FROM ad_recrawl_requests WHERE ad_id = ?',
    )
      .bind(504)
      .first<{ index_now_result: string }>()
    expect(disabledRow?.index_now_result).toBe('disabled')
  })

  test('bounded cleanup expires stale open rows and old completed rows only', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const insert = db.prepare(
      `INSERT INTO ad_recrawl_requests (ad_id, user_id, requested_at, completed_at) VALUES (?, ?, ?, ?)`,
    )
    await insert.bind(1, 7, now - RECRAWL_PENDING_TTL_MS - 1, null).run()
    await insert.bind(2, 7, now - 1_000, now - RECRAWL_RETENTION_MS - 1).run()
    await insert.bind(3, 7, now - 1_000, null).run()
    await insert.bind(4, 7, now - 1_000, now - 1_000).run()

    await cleanupRecrawlRequests(env, now)

    const rows = await db
      .prepare('SELECT ad_id FROM ad_recrawl_requests ORDER BY ad_id')
      .all<{ ad_id: number }>()
    expect(rows.results.map((row) => row.ad_id)).toEqual([3, 4])
  })

  test('hard row cap trims completed rows only and preserves pending work', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.UTC(2026, 11, 29, 10)
    const digits =
      '(SELECT 0 AS n UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9)'
    await db
      .prepare(
        `WITH digits(n) AS ${digits},
              nums(n) AS (
                SELECT a.n * 1000 + b.n * 100 + c.n * 10 + d.n AS n
                FROM digits a, digits b, digits c, digits d
              )
         INSERT INTO ad_recrawl_requests (ad_id, user_id, requested_at, completed_at)
         SELECT n + 1, 7, ?, ? FROM nums WHERE n < ?`,
      )
      .bind(now - 10_000, now - 10_000, RECRAWL_MAX_ROWS)
      .run()
    const openAdId = 9_001
    await db
      .prepare('INSERT INTO ad_recrawl_requests (ad_id, user_id, requested_at) VALUES (?, ?, ?)')
      .bind(openAdId, 7, now - 20 * 24 * 60 * 60 * 1000)
      .run()

    await cleanupRecrawlRequests(env, now)

    const open = await db
      .prepare('SELECT ad_id FROM ad_recrawl_requests WHERE completed_at IS NULL ORDER BY ad_id')
      .all<{ ad_id: number }>()
    expect(open.results.map((row) => row.ad_id)).toEqual([openAdId])
    const total = await db
      .prepare('SELECT count(*) AS count FROM ad_recrawl_requests')
      .first<{ count: number }>()
    expect(total?.count).toBe(RECRAWL_MAX_ROWS)
  })
})

const API_ORIGIN = 'https://reklama55.test'

async function apiRequest(
  env: Env,
  path: string,
  init: { method?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const request = new Request(`${API_ORIGIN}${path}`, { method: init.method ?? 'GET' })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return await apiApp.fetch(request, env)
}

describe('recrawl account BFF route', () => {
  test('requires session and CSRF, hides non-owned ads and merges state into My ads', async () => {
    const db = createTestDb()
    const env = makeEnv(db, {
      UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
      RATE_LIMITER: { limit: async () => ({ success: true }) },
      AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    })
    const created = await createAccountSession(env, {
      userId: 7,
      token: 'upstream-token-1',
    })
    const cookie = created.setCookie.split(';')[0]!
    mockUpstream({ ownedIds: [501], liveIds: [501] })

    const unauthenticated = await apiRequest(env, '/api/v1/account/ads/501/recrawl', {
      method: 'POST',
      headers: { Origin: API_ORIGIN, 'x-r5-csrf': '1' },
    })
    expect(unauthenticated.status).toBe(401)

    const missingCsrf = await apiRequest(env, '/api/v1/account/ads/501/recrawl', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: API_ORIGIN },
    })
    expect(missingCsrf.status).toBe(403)

    const notOwned = await apiRequest(env, '/api/v1/account/ads/502/recrawl', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: API_ORIGIN, 'x-r5-csrf': '1' },
    })
    expect(notOwned.status).toBe(404)

    const submitted = await apiRequest(env, '/api/v1/account/ads/501/recrawl', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: API_ORIGIN, 'x-r5-csrf': '1' },
    })
    expect(submitted.status).toBe(200)
    expect(submitted.headers.get('Cache-Control')).toBe('no-store')
    expect(await submitted.json()).toMatchObject({
      ok: true,
      adId: 501,
      indexNow: 'unavailable',
    })

    const list = await apiRequest(env, '/api/v1/account/ads?page=1', {
      headers: { Cookie: cookie },
    })
    expect(list.status).toBe(200)
    const body = (await list.json()) as {
      items: Array<{ id: number; recrawl?: { pending: boolean; cooldown: boolean } }>
    }
    expect(body.items[0]).toMatchObject({
      id: 501,
      recrawl: { pending: true, cooldown: true },
    })
  })
})
