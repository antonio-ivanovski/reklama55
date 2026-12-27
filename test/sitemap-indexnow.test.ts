import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { browseSitemapPairs } from '#/lib/browse'
import { apiApp } from '#/server/api/app'
import {
  SITEMAP_LISTING_MAX_IDS,
  buildListingSitemapXml,
  buildSitemapIndexXml,
  buildSitemapXml,
  listStaticSitemapPairs,
} from '#/server/api/sitemap'
import {
  INDEXNOW_COOLDOWN_MS,
  INDEXNOW_DEDUPE_MS,
  INDEXNOW_PENDING_MAX,
  INDEXNOW_PENDING_TTL_MS,
  flushPendingIndexNow,
  handleIndexNowKeyFileRequest,
  isIndexNowKeyFilePath,
  notifyIndexNowChange,
  resolveIndexNowConfig,
  verifiedCanonicalProductionOrigin,
} from '#/server/indexnow.server'
import {
  SITEMAP_AD_TTL_MS,
  loadSitemapAdIds,
  loadSuppressedSitemapPaths,
  recordCanonicalAdObservation,
  recordNoindexObservation,
} from '#/server/sitemap/observations.server'
import {
  findRobotsMetaContent,
  observeResponseRobots,
  observeSitemapResponse,
  parseCanonicalAdPath,
} from '#/server/sitemap/response-observer.server'

const ORIGIN = 'https://reklama55.org'
const KEY = 'indexnow-test-key-2026'
const MIGRATION_SQL = ['0005_sitemap_indexnow.sql', '0006_indexnow_pending.sql']
  .map((file) => readFileSync(join(import.meta.dir, '..', 'migrations', file), 'utf8'))
  .join('\n')
const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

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
      meta: { changes: result.changes },
    } as unknown as D1Result
  }
}

function createTestDb(): D1Database {
  const raw = new Database(':memory:')
  raw.exec(MIGRATION_SQL)
  cleanups.push(() => raw.close())
  const adapter = {
    prepare: (sql: string) => new SqliteStatement(raw, sql),
  }
  return adapter as unknown as D1Database
}

function makeEnv(db?: D1Database, extra: Record<string, unknown> = {}): Env {
  return { ...(db ? { DB: db } : {}), ...extra } as unknown as Env
}

function captureIndexNowFetch(status = 200): {
  calls: Array<{ url: string; body: Record<string, unknown>; init?: RequestInit }>
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
} {
  const calls: Array<{ url: string; body: Record<string, unknown>; init?: RequestInit }> = []
  return {
    calls,
    fetchImpl: async (input, init) => {
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
      calls.push({ url: input, body, ...(init ? { init } : {}) })
      return new Response(status === 200 ? null : 'failed', { status })
    },
  }
}

function streamOf(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
}

function htmlResponse(chunks: readonly string[], status = 200): Response {
  const encoder = new TextEncoder()
  return new Response(streamOf(chunks.map((chunk) => encoder.encode(chunk))), {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}

describe('sitemap builders', () => {
  test('static sitemap drops rerouted searches, includes browse pages once and has no lastmod', async () => {
    const xml = await buildSitemapXml('https://live.example/')
    for (const id of [24, 158, 159, 559, 581, 582, 63]) {
      expect(xml).not.toContain(`/search?cat=${id}</loc>`)
    }
    for (const pair of browseSitemapPairs()) {
      expect(xml).toContain(`https://live.example${pair.mk}</loc>`)
      expect(xml).toContain(`https://live.example${pair.en}</loc>`)
    }
    expect(xml.match(/https:\/\/live\.example\/mk\/browse<\/loc>/g)).toHaveLength(1)
    expect(xml).not.toContain('<lastmod>')

    const pairs = listStaticSitemapPairs()
    const paths = pairs.flatMap((pair) => [pair.mk, pair.en])
    expect(new Set(paths).size).toBe(paths.length)
    expect(pairs.length * 2).toBe(xml.match(/<url>/g)?.length ?? 0)
  })

  test('static sitemap suppresses a pair when either locale is known noindex', async () => {
    const xml = await buildSitemapXml('https://live.example', {
      suppressedPaths: new Set(['/mk/c/vozila']),
    })
    expect(xml).not.toContain('https://live.example/mk/c/vozila</loc>')
    expect(xml).not.toContain('https://live.example/en/c/vozila</loc>')
    expect(xml).toContain('https://live.example/mk/browse</loc>')
  })

  test('listing sitemap validates, dedupes, caps and renders locale alternates', () => {
    const xml = buildListingSitemapXml('https://live.example', [
      42,
      42,
      -1,
      0,
      4.5,
      Number.MAX_SAFE_INTEGER + 1,
      7,
    ])
    expect(xml.match(/<url>/g)).toHaveLength(4)
    expect(xml).toContain('https://live.example/mk/ad/42</loc>')
    expect(xml).toContain('https://live.example/en/ad/42</loc>')
    expect(xml).toContain('https://live.example/mk/ad/7</loc>')
    expect(xml).not.toContain('/ad/-1')
    expect(xml).not.toContain('/ad/0')
    expect(xml).not.toContain('/ad/4.5')
    expect(xml).toContain('hreflang="mk"')
    expect(xml).toContain('hreflang="en"')
    expect(xml).toContain('hreflang="x-default"')
    expect(xml).not.toContain('<lastmod>')

    const many = Array.from({ length: SITEMAP_LISTING_MAX_IDS + 25 }, (_, index) => index + 1)
    const capped = buildListingSitemapXml('https://live.example', many)
    expect(capped.match(/<url>/g)).toHaveLength(SITEMAP_LISTING_MAX_IDS * 2)
  })

  test('sitemap index includes the optional ads child without lastmod', () => {
    const withoutAds = buildSitemapIndexXml('https://live.example')
    expect(withoutAds).toContain('<sitemapindex')
    expect(withoutAds).toContain('https://live.example/sitemap-pages.xml')
    expect(withoutAds).not.toContain('sitemap-ads.xml')
    expect(withoutAds).not.toContain('<lastmod>')

    const withAds = buildSitemapIndexXml('https://live.example', { includeAds: true })
    expect(withAds).toContain('https://live.example/sitemap-pages.xml')
    expect(withAds).toContain('https://live.example/sitemap-ads.xml')
    expect(withAds).not.toContain('reklama55.example')
  })
})

describe('sitemap API with D1 observations', () => {
  test('advertises sitemap-ads only while recent observations exist and bounds the listing set', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.now()
    await recordCanonicalAdObservation(env, { locale: 'mk', id: 42, outcome: 'seen' }, { now })
    await recordCanonicalAdObservation(
      env,
      { locale: 'mk', id: 77, outcome: 'seen' },
      { now: now - SITEMAP_AD_TTL_MS - 60_000 },
    )

    const index = await apiApp.request('https://live.example/sitemap.xml', undefined, env)
    const indexXml = await index.text()
    expect(index.status).toBe(200)
    expect(indexXml).toContain('https://live.example/sitemap-pages.xml')
    expect(indexXml).toContain('https://live.example/sitemap-ads.xml')
    expect(indexXml).not.toContain('<lastmod>')

    const ads = await apiApp.request('https://live.example/sitemap-ads.xml', undefined, env)
    const adsXml = await ads.text()
    expect(ads.status).toBe(200)
    expect(adsXml).toContain('https://live.example/mk/ad/42</loc>')
    expect(adsXml).toContain('https://live.example/en/ad/42</loc>')
    expect(adsXml).not.toContain('/ad/77</loc>')
    expect(adsXml).not.toContain('<lastmod>')
    expect(adsXml).toContain('hreflang="x-default"')
  })

  test('suppresses recently observed noindex static pairs from sitemap-pages', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.now()
    await recordNoindexObservation(env, '/mk/c/vozila', 'noindex', { now })
    expect(await loadSuppressedSitemapPaths(env, now)).toContain('/mk/c/vozila')
    expect(await loadSuppressedSitemapPaths(env, now + 2 * SITEMAP_AD_TTL_MS)).toContain(
      '/mk/c/vozila',
    )

    const pages = await apiApp.request('https://live.example/sitemap-pages.xml', undefined, env)
    const xml = await pages.text()
    expect(xml).not.toContain('https://live.example/mk/c/vozila</loc>')
    expect(xml).not.toContain('https://live.example/en/c/vozila</loc>')
    expect(xml).toContain('https://live.example/mk/browse</loc>')
    expect(xml).not.toContain('<lastmod>')
  })
})

describe('canonical ad observations and IndexNow changes', () => {
  test('adds once, removes on confirmed 404, and notifies only actual transitions', async () => {
    const db = createTestDb()
    const envWithKey = makeEnv(db, { INDEXNOW_KEY: KEY })
    const dbOnlyEnv = makeEnv(db)
    const base = Date.now()
    const capture = captureIndexNowFetch()
    const notifyOptions = {
      canonicalOrigin: ORIGIN,
      fetchImpl: capture.fetchImpl,
    }

    const first = await recordCanonicalAdObservation(
      envWithKey,
      { locale: 'mk', id: 123, outcome: 'seen' },
      { ...notifyOptions, now: base },
    )
    expect(first).toEqual({ changed: true, indexNow: 'submitted' })
    expect(capture.calls).toHaveLength(1)
    expect(capture.calls[0]?.url).toBe('https://api.indexnow.org/indexnow')
    expect(capture.calls[0]?.body).toEqual({
      host: 'reklama55.org',
      key: KEY,
      keyLocation: `${ORIGIN}/${KEY}.txt`,
      urlList: [`${ORIGIN}/mk/ad/123`],
    })

    const repeat = await recordCanonicalAdObservation(
      envWithKey,
      { locale: 'mk', id: 123, outcome: 'seen' },
      { ...notifyOptions, now: base + 1_000 },
    )
    expect(repeat).toEqual({ changed: false, indexNow: null })
    expect(capture.calls).toHaveLength(1)

    await recordCanonicalAdObservation(
      dbOnlyEnv,
      { locale: 'en', id: 456, outcome: 'seen' },
      { now: base - 1_000 },
    )
    const removed = await recordCanonicalAdObservation(
      envWithKey,
      { locale: 'en', id: 456, outcome: 'missing' },
      { ...notifyOptions, now: base + INDEXNOW_COOLDOWN_MS + 1_000 },
    )
    expect(removed).toEqual({ changed: true, indexNow: 'submitted' })
    expect(capture.calls.at(-1)?.body).toMatchObject({
      urlList: [`${ORIGIN}/en/ad/456`],
    })
    expect(await loadSitemapAdIds(dbOnlyEnv, base)).toEqual([123])

    const throttled = await recordCanonicalAdObservation(
      envWithKey,
      { locale: 'mk', id: 789, outcome: 'seen' },
      { ...notifyOptions, now: base + INDEXNOW_COOLDOWN_MS + 2_000 },
    )
    expect(throttled.changed).toBe(true)
    expect(throttled.indexNow).toBe('throttled')
    expect(capture.calls).toHaveLength(2)

    const unknownMissing = await recordCanonicalAdObservation(
      envWithKey,
      { locale: 'mk', id: 999, outcome: 'missing' },
      { ...notifyOptions, now: base + 2 * INDEXNOW_COOLDOWN_MS + 2_000 },
    )
    expect(unknownMissing).toEqual({ changed: false, indexNow: null })
    expect(capture.calls.at(-1)?.body.urlList).toEqual([`${ORIGIN}/mk/ad/789`])
  })

  test('URL dedupe blocks replay of the same listing URL within the window', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const base = Date.now()
    const capture = captureIndexNowFetch()
    const options = { canonicalOrigin: ORIGIN, fetchImpl: capture.fetchImpl }

    expect(await notifyIndexNowChange(env, ['/mk/ad/55'], { ...options, now: base })).toBe(
      'submitted',
    )
    expect(await notifyIndexNowChange(env, ['/mk/ad/55'], { ...options, now: base + 2_000 })).toBe(
      'deduped',
    )
    expect(capture.calls).toHaveLength(1)

    const afterWindow = base + INDEXNOW_DEDUPE_MS + INDEXNOW_COOLDOWN_MS + 1_000
    // The URL dedupe window has elapsed, so a new actual change can be sent again.
    expect(
      await notifyIndexNowChange(env, ['/mk/ad/55'], {
        ...options,
        now: afterWindow,
      }),
    ).toBe('submitted')
    expect(capture.calls).toHaveLength(2)
  })

  test('static noindex/index transitions are recorded once and notify only transitions', async () => {
    const db = createTestDb()
    const envWithKey = makeEnv(db, { INDEXNOW_KEY: KEY })
    const dbOnlyEnv = makeEnv(db)
    const now = Date.now()
    const capture = captureIndexNowFetch()
    const notifyOptions = { canonicalOrigin: ORIGIN, fetchImpl: capture.fetchImpl }

    const first = await recordNoindexObservation(envWithKey, '/mk/c/vozila', 'noindex', {
      ...notifyOptions,
      now,
    })
    expect(first).toEqual({ changed: true, indexNow: 'submitted' })
    expect(capture.calls[0]?.body).toMatchObject({
      urlList: [`${ORIGIN}/mk/c/vozila`],
    })

    const repeat = await recordNoindexObservation(envWithKey, '/mk/c/vozila', 'noindex', {
      ...notifyOptions,
      now: now + INDEXNOW_COOLDOWN_MS + 1_000,
    })
    expect(repeat.changed).toBe(false)
    expect(capture.calls).toHaveLength(1)

    await recordNoindexObservation(dbOnlyEnv, '/mk/b/bmw', 'noindex', { now: now - 1_000 })
    const cleared = await recordNoindexObservation(envWithKey, '/mk/b/bmw', 'index', {
      ...notifyOptions,
      now: now + INDEXNOW_COOLDOWN_MS + 2_000,
    })
    expect(cleared).toEqual({ changed: true, indexNow: 'submitted' })
    expect(capture.calls.at(-1)?.body).toMatchObject({
      urlList: [`${ORIGIN}/mk/b/bmw`],
    })
    expect(
      (await loadSuppressedSitemapPaths(envWithKey, now + INDEXNOW_COOLDOWN_MS + 2_000)).has(
        '/mk/b/bmw',
      ),
    ).toBe(false)
  })

  test('drains throttled bursts FIFO in capped batches across later flushes', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const base = Date.now()
    const capture = captureIndexNowFetch()
    const options = { canonicalOrigin: ORIGIN, fetchImpl: capture.fetchImpl }

    expect(await notifyIndexNowChange(env, ['/mk/ad/1'], { ...options, now: base })).toBe(
      'submitted',
    )
    const burstA = Array.from({ length: 11 }, (_, index) => `/mk/ad/${101 + index}`)
    const burstB = Array.from({ length: 11 }, (_, index) => `/mk/ad/${112 + index}`)
    expect(await notifyIndexNowChange(env, burstA, { ...options, now: base + 1_000 })).toBe(
      'throttled',
    )
    expect(await notifyIndexNowChange(env, burstB, { ...options, now: base + 2_000 })).toBe(
      'throttled',
    )
    expect(capture.calls).toHaveLength(1)
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results?.map(
        (row) => row.url,
      ),
    ).toHaveLength(22)

    const firstFlush = await flushPendingIndexNow(env, {
      ...options,
      now: base + INDEXNOW_COOLDOWN_MS + 1_000,
    })
    expect(firstFlush).toBe('submitted')
    expect(capture.calls).toHaveLength(2)
    expect(capture.calls[1]?.body.urlList).toEqual(
      [...burstA, ...burstB.slice(0, 9)].map((path) => `${ORIGIN}${path}`),
    )

    const partial = await db
      .prepare('SELECT url FROM indexnow_pending ORDER BY queued_at ASC, id ASC')
      .all<{ url: string }>()
    expect(partial.results?.map((row) => row.url)).toEqual(
      burstB.slice(9).map((path) => `${ORIGIN}${path}`),
    )

    const secondFlush = await flushPendingIndexNow(env, {
      ...options,
      now: base + 2 * INDEXNOW_COOLDOWN_MS + 2_000,
    })
    expect(secondFlush).toBe('submitted')
    expect(capture.calls).toHaveLength(3)
    expect(capture.calls[2]?.body.urlList).toEqual(
      burstB.slice(9).map((path) => `${ORIGIN}${path}`),
    )
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toHaveLength(0)

    expect(
      await flushPendingIndexNow(env, { ...options, now: base + 3 * INDEXNOW_COOLDOWN_MS + 3_000 }),
    ).toBe('deduped')
    expect(capture.calls).toHaveLength(3)
  })

  test('keeps failed pending URLs through cooldown and retries without dropping them', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const base = Date.now()
    const failing = captureIndexNowFetch(503)
    const succeeding = captureIndexNowFetch()
    const url = `${ORIGIN}/mk/ad/71`

    expect(
      await notifyIndexNowChange(env, ['/mk/ad/71'], {
        canonicalOrigin: ORIGIN,
        fetchImpl: failing.fetchImpl,
        now: base,
      }),
    ).toBe('failed')
    expect(failing.calls).toHaveLength(1)
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toEqual([{ url }])

    expect(
      await flushPendingIndexNow(env, {
        canonicalOrigin: ORIGIN,
        fetchImpl: succeeding.fetchImpl,
        now: base + 1_000,
      }),
    ).toBe('throttled')
    expect(succeeding.calls).toHaveLength(0)

    expect(
      await flushPendingIndexNow(env, {
        canonicalOrigin: ORIGIN,
        fetchImpl: failing.fetchImpl,
        now: base + INDEXNOW_COOLDOWN_MS + 1_000,
      }),
    ).toBe('failed')
    expect(failing.calls).toHaveLength(2)
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toEqual([{ url }])

    expect(
      await flushPendingIndexNow(env, {
        canonicalOrigin: ORIGIN,
        fetchImpl: succeeding.fetchImpl,
        now: base + 2 * INDEXNOW_COOLDOWN_MS + 2_000,
      }),
    ).toBe('submitted')
    expect(succeeding.calls).toHaveLength(1)
    expect(succeeding.calls[0]?.body.urlList).toEqual([url])
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toHaveLength(0)

    expect(
      await flushPendingIndexNow(env, {
        canonicalOrigin: ORIGIN,
        fetchImpl: succeeding.fetchImpl,
        now: base + 3 * INDEXNOW_COOLDOWN_MS + 3_000,
      }),
    ).toBe('deduped')
    expect(succeeding.calls).toHaveLength(1)
  })

  test('validates pending URLs, removes deduped/expired rows and never submits arbitrary hosts', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const base = Date.now()
    const capture = captureIndexNowFetch()
    const options = { canonicalOrigin: ORIGIN, fetchImpl: capture.fetchImpl }

    expect(await notifyIndexNowChange(env, ['/mk/ad/90'], { ...options, now: base })).toBe(
      'submitted',
    )
    const seeded: Array<[string, number]> = [
      [`${ORIGIN}/mk/ad/90`, base + 100],
      ['https://evil.example/mk/ad/1', base + 200],
      [`${ORIGIN}/mk/search?cat=1`, base + 300],
      [`${ORIGIN}/mk/ad/91`, base + 400],
      [`${ORIGIN}/mk/ad/92`, base - INDEXNOW_PENDING_TTL_MS - 1_000],
    ]
    for (const [url, queuedAt] of seeded) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- small fixed test seed
      await db
        .prepare('INSERT INTO indexnow_pending (url, queued_at) VALUES (?, ?)')
        .bind(url, queuedAt)
        .run()
    }

    expect(
      await flushPendingIndexNow(env, {
        ...options,
        now: base + INDEXNOW_COOLDOWN_MS + 1_000,
      }),
    ).toBe('submitted')
    expect(capture.calls).toHaveLength(2)
    expect(capture.calls[1]?.body.urlList).toEqual([`${ORIGIN}/mk/ad/91`])
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toHaveLength(0)
    for (const call of capture.calls) {
      for (const submittedUrl of call.body.urlList as string[]) {
        expect(submittedUrl.startsWith(`${ORIGIN}/`)).toBe(true)
      }
    }

    await db
      .prepare('INSERT INTO indexnow_pending (url, queued_at) VALUES (?, ?)')
      .bind(`${ORIGIN}/mk/ad/90`, base + INDEXNOW_COOLDOWN_MS + 2_000)
      .run()
    expect(
      await flushPendingIndexNow(env, {
        ...options,
        now: base + 2 * INDEXNOW_COOLDOWN_MS + 2_000,
      }),
    ).toBe('deduped')
    expect(capture.calls).toHaveLength(2)
    expect(
      (await db.prepare('SELECT url FROM indexnow_pending').all<{ url: string }>()).results,
    ).toHaveLength(0)
  })

  test('bounds pending storage by keeping the newest entries within the cap', async () => {
    const db = createTestDb()
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    const base = Date.now()
    const capture = captureIndexNowFetch()
    const options = { canonicalOrigin: ORIGIN, fetchImpl: capture.fetchImpl }

    expect(await notifyIndexNowChange(env, ['/mk/ad/1'], { ...options, now: base })).toBe(
      'submitted',
    )
    for (let index = 0; index < INDEXNOW_PENDING_MAX + 10; index += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded test seed
      await db
        .prepare('INSERT INTO indexnow_pending (url, queued_at) VALUES (?, ?)')
        .bind(`${ORIGIN}/mk/ad/${1000 + index}`, base - 5_000 + index)
        .run()
    }

    expect(
      await notifyIndexNowChange(env, ['/mk/ad/9999'], { ...options, now: base + 1_000 }),
    ).toBe('throttled')
    const rows = (
      await db
        .prepare('SELECT url FROM indexnow_pending ORDER BY queued_at ASC, id ASC')
        .all<{ url: string }>()
    ).results?.map((row) => row.url)
    expect(rows).toHaveLength(INDEXNOW_PENDING_MAX)
    expect(rows).not.toContain(`${ORIGIN}/mk/ad/1000`)
    expect(rows).toContain(`${ORIGIN}/mk/ad/9999`)
  })

  test('flush fails soft when disabled or unavailable without querying D1 when disabled', async () => {
    const throwingDb = {
      prepare() {
        throw new Error('D1 should not be queried when IndexNow is disabled')
      },
    } as unknown as D1Database
    const capture = captureIndexNowFetch()
    expect(
      await flushPendingIndexNow(makeEnv(throwingDb, { INDEXNOW_KEY: KEY }), {
        canonicalOrigin: 'https://reklama55.example',
        fetchImpl: capture.fetchImpl,
      }),
    ).toBe('disabled')
    expect(
      await flushPendingIndexNow(makeEnv(throwingDb), {
        canonicalOrigin: ORIGIN,
        fetchImpl: capture.fetchImpl,
      }),
    ).toBe('disabled')
    expect(
      await flushPendingIndexNow(makeEnv(undefined, { INDEXNOW_KEY: KEY }), {
        canonicalOrigin: ORIGIN,
        fetchImpl: capture.fetchImpl,
      }),
    ).toBe('unavailable')
    expect(capture.calls).toHaveLength(0)
  })

  test('fails soft when IndexNow is unconfigured, invalid or the fetch fails', async () => {
    const db = createTestDb()
    const base = Date.now()
    const capture = captureIndexNowFetch()
    expect(
      await notifyIndexNowChange(makeEnv(db, { INDEXNOW_KEY: KEY }), ['/mk/ad/55'], {
        canonicalOrigin: 'https://reklama55.example',
        fetchImpl: capture.fetchImpl,
        now: base,
      }),
    ).toBe('disabled')
    expect(
      await notifyIndexNowChange(makeEnv(db, { INDEXNOW_KEY: 'short' }), ['/mk/ad/55'], {
        canonicalOrigin: ORIGIN,
        fetchImpl: capture.fetchImpl,
        now: base,
      }),
    ).toBe('disabled')
    expect(capture.calls).toHaveLength(0)

    const failing = captureIndexNowFetch(503)
    const env = makeEnv(db, { INDEXNOW_KEY: KEY })
    expect(
      await notifyIndexNowChange(env, ['/mk/ad/56'], {
        canonicalOrigin: ORIGIN,
        fetchImpl: failing.fetchImpl,
        now: base,
      }),
    ).toBe('failed')
    expect(failing.calls).toHaveLength(1)
  })
})

describe('IndexNow opt-in config and key file', () => {
  test('requires a valid server key and a verified fixed production HTTPS origin', () => {
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: KEY }, ORIGIN)).toEqual({
      origin: ORIGIN,
      host: 'reklama55.org',
      key: KEY,
      keyFileName: `${KEY}.txt`,
      keyLocation: `${ORIGIN}/${KEY}.txt`,
    })
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: KEY }, 'https://reklama55.example')).toBeNull()
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: KEY }, 'http://reklama55.org')).toBeNull()
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: KEY }, 'https://reklama55.org/path')).toBeNull()
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: KEY }, 'http://localhost:8787')).toBeNull()
    expect(resolveIndexNowConfig({ INDEXNOW_KEY: 'short' }, ORIGIN)).toBeNull()
    expect(resolveIndexNowConfig({}, ORIGIN)).toBeNull()
    expect(verifiedCanonicalProductionOrigin('https://reklama55.org/')).toBe(ORIGIN)
    expect(verifiedCanonicalProductionOrigin('https://user@reklama55.org')).toBeNull()
  })

  test('serves the key file only on the canonical origin for the configured key', async () => {
    const env = { INDEXNOW_KEY: KEY }
    const canonical = `${ORIGIN}/${KEY}.txt`
    expect(isIndexNowKeyFilePath(`/${KEY}.txt`, env, ORIGIN)).toBe(true)
    expect(isIndexNowKeyFilePath('/robots.txt', env, ORIGIN)).toBe(false)
    expect(isIndexNowKeyFilePath(`/${KEY}.txt`, {}, ORIGIN)).toBe(false)

    const request = new Request(canonical)
    const response = handleIndexNowKeyFileRequest(request, new URL(canonical), env, ORIGIN)
    expect(response?.status).toBe(200)
    expect(response?.headers.get('Content-Type')).toContain('text/plain')
    expect(response?.headers.get('Cache-Control')).toBe('public, max-age=3600')
    expect(await response?.text()).toBe(KEY)

    const wrongHost = `https://preview.reklama55.org/${KEY}.txt`
    const wrongHostResponse = handleIndexNowKeyFileRequest(
      new Request(wrongHost),
      new URL(wrongHost),
      env,
      ORIGIN,
    )
    expect(wrongHostResponse?.status).toBe(404)
    expect(await wrongHostResponse?.text()).not.toContain(KEY)

    const query = `${canonical}?x=1`
    expect(
      handleIndexNowKeyFileRequest(new Request(query), new URL(query), env, ORIGIN)?.status,
    ).toBe(404)

    const other = `${ORIGIN}/another-key-file.txt`
    expect(handleIndexNowKeyFileRequest(new Request(other), new URL(other), env, ORIGIN)).toBeNull()
    expect(
      handleIndexNowKeyFileRequest(
        new Request(canonical),
        new URL(canonical),
        env,
        'https://reklama55.example',
      ),
    ).toBeNull()
  })
})

describe('HTML response observations', () => {
  test('parses only canonical numeric ad paths', () => {
    expect(parseCanonicalAdPath('/mk/ad/123')).toEqual({ locale: 'mk', id: 123 })
    expect(parseCanonicalAdPath('/en/ad/9')).toEqual({ locale: 'en', id: 9 })
    expect(parseCanonicalAdPath('/mk/ad/0123')).toBeNull()
    expect(parseCanonicalAdPath('/mk/ad/abc')).toBeNull()
    expect(parseCanonicalAdPath('/mk/ad/0')).toBeNull()
    expect(parseCanonicalAdPath('/mk/ads/123')).toBeNull()
    expect(findRobotsMetaContent('<meta content="noindex, follow" name="robots">')).toBe(
      'noindex, follow',
    )
    expect(findRobotsMetaContent('<meta name="description" content="noindex">')).toBeNull()
  })

  test('streams HTML unchanged while recording recent noindex and clearing on index', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.now()
    const html =
      '<!doctype html><html><head><title>Empty</title><meta name="robots" content="noindex, follow"></head><body>' +
      'x'.repeat(20_000) +
      '</body></html>'
    const request = new Request('https://live.example/mk/c/vozila', {
      method: 'GET',
      headers: { 'X-Robots-Tag': 'index', 'X-Forwarded-Host': 'evil.example' },
    })
    const response = htmlResponse([html.slice(0, 37), html.slice(37, 120), html.slice(120)])
    const observed = observeSitemapResponse(request, new URL(request.url), response, env, { now })
    expect(await observed.response.text()).toBe(html)
    await observed.task
    expect(await loadSuppressedSitemapPaths(env, now)).toContain('/mk/c/vozila')

    const indexRequest = new Request('https://live.example/mk/c/vozila')
    const indexed = observeSitemapResponse(
      indexRequest,
      new URL(indexRequest.url),
      htmlResponse([
        '<!doctype html><html><head><meta content="index, follow" name="robots"></head><body>ok</body></html>',
      ]),
      env,
      { now: now + 1_000 },
    )
    expect(await indexed.response.text()).toContain('ok')
    await indexed.task
    expect((await loadSuppressedSitemapPaths(env, now + 1_000)).has('/mk/c/vozila')).toBe(false)
  })

  test('ignores noncanonical requests, non-HTML responses and oversized heads', async () => {
    const db = createTestDb()
    const env = makeEnv(db)
    const now = Date.now()
    const html = '<html><head><title>x</title></head><body>ok</body></html>'

    const queryRequest = new Request('https://live.example/mk/ad/12?utm=1')
    expect(
      observeSitemapResponse(queryRequest, new URL(queryRequest.url), htmlResponse([html]), env)
        .task,
    ).toBeNull()

    const postRequest = new Request('https://live.example/mk/ad/12', { method: 'POST' })
    expect(
      observeSitemapResponse(postRequest, new URL(postRequest.url), htmlResponse([html]), env).task,
    ).toBeNull()

    const jsonResponse = new Response('{"ok":true}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
    const adRequest = new Request('https://live.example/mk/ad/12')
    expect(
      observeSitemapResponse(adRequest, new URL(adRequest.url), jsonResponse, env).task,
    ).toBeNull()

    const { result } = observeResponseRobots(
      htmlResponse(['<html><head><meta name="robots" content="noindex"></head>']),
      16,
    )
    expect(await result).toBe('unknown')

    const canonical = observeSitemapResponse(
      new Request('https://live.example/mk/ad/321'),
      new URL('https://live.example/mk/ad/321'),
      htmlResponse(['<html><head><title>Listing</title></head><body>ok</body></html>'], 200),
      env,
      { now },
    )
    await canonical.task
    expect(await loadSitemapAdIds(env, now)).toEqual([321])

    const missing = observeSitemapResponse(
      new Request('https://live.example/mk/ad/321'),
      new URL('https://live.example/mk/ad/321'),
      htmlResponse(['<html><body>not found</body></html>'], 404),
      env,
      { now: now + 1_000 },
    )
    await missing.task
    expect(await loadSitemapAdIds(env, now + 1_000)).toEqual([])

    const nonHtmlMissing = observeSitemapResponse(
      new Request('https://live.example/en/ad/654'),
      new URL('https://live.example/en/ad/654'),
      new Response('not found', { status: 404, headers: { 'Content-Type': 'text/plain' } }),
      env,
    )
    expect(nonHtmlMissing.task).toBeNull()
  })
})
