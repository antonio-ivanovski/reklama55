import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AdBadges, AdDetail, AdSummary, Price, SearchParams, SearchResult } from '#/lib/domain'
import { clearMemoryCache } from '#/server/cache.server'
import {
  AD_POLL_INTERVAL_MS,
  EVENT_RETENTION_MS,
  MAX_D1_CALLS_PER_RUN,
  MAX_REQUESTS_PER_RUN,
  OBSERVATION_RETENTION_MS,
  RETRY_BASE_MS,
  SEARCH_POLL_INTERVAL_MS,
  STALE_ACCOUNT_MS,
  monitorAlertsWithDeps,
  type AlertMonitorDeps,
} from '#/server/notifications/monitor.server'
import { getAdById } from '#/server/services/ads.server'
import { searchAds } from '#/server/services/search.server'

const T0 = 1_900_000_000_000

const openDatabases: Database[] = []

afterEach(() => {
  for (const sqlite of openDatabases.splice(0)) sqlite.close()
})

type SqlBind = string | number | null | boolean | bigint | Uint8Array

interface TestCounters {
  statements: number
  batches: number
}

interface TestContext {
  sqlite: Database
  env: Env
  counters: TestCounters
}

function createEnv(db: D1Database): Env {
  return { DB: db } as unknown as Env
}

function setup(): TestContext {
  const sqlite = new Database(':memory:')
  openDatabases.push(sqlite)
  sqlite.exec('PRAGMA foreign_keys = ON')
  const migrationsDir = join(import.meta.dir, '..', 'migrations')
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .toSorted()
  for (const file of files) sqlite.exec(readFileSync(join(migrationsDir, file), 'utf8'))

  const counters: TestCounters = { statements: 0, batches: 0 }
  const makeStatement = (sql: string) => {
    let values: SqlBind[] = []
    const statement = {
      bind(...next: SqlBind[]) {
        values = next
        return statement
      },
      async run() {
        counters.statements += 1
        const result = sqlite.query(sql).run(...values)
        return {
          success: true,
          meta: { changes: result.changes, last_row_id: Number(result.lastInsertRowid) },
        }
      },
      async first<T>() {
        counters.statements += 1
        const row = sqlite.query(sql).get(...values)
        return (row ?? null) as T | null
      },
      async all<T>() {
        counters.statements += 1
        return { success: true, results: sqlite.query(sql).all(...values) as T[], meta: {} }
      },
    }
    return statement
  }
  const d1 = {
    prepare: (sql: string) => makeStatement(sql),
    async batch(prepared: Array<{ run: () => Promise<unknown> }>) {
      counters.batches += 1
      const results = []
      for (const statement of prepared) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- fake D1 batch executes statements in order
        results.push(await statement.run())
      }
      return results
    },
  } as unknown as D1Database
  return { sqlite, env: createEnv(d1), counters }
}

function addUser(
  sqlite: Database,
  input: {
    id: number
    email?: string | null
    locale?: string
    emailEnabled?: number
    inAppEnabled?: number
    immediate?: number
    updatedAt: number
  },
): void {
  sqlite
    .query(
      `INSERT INTO alert_users (user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .run(
      input.id,
      input.email === undefined ? `enc:user-${input.id}` : input.email,
      input.locale ?? 'mk',
      input.emailEnabled ?? 1,
      input.inAppEnabled ?? 1,
      input.immediate ?? 0,
      input.updatedAt,
    )
}

function addSubscription(
  sqlite: Database,
  input: {
    id: string
    userId: number
    kind: 'ad' | 'search'
    target: string
    label?: string
    mode?: 'drop' | 'change' | 'target' | 'added' | 'search'
    threshold?: number | null
    currency?: string | null
    emailEnabled?: number
    createdAt?: number
    nextCheck?: number
    initialized?: number
    misses?: number
  },
): void {
  sqlite
    .query(
      `INSERT INTO alert_subscriptions (
         id, user_id, kind, target, label, mode, threshold, currency, email_enabled,
         created_at, next_check, initialized, misses
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
    )
    .run(
      input.id,
      input.userId,
      input.kind,
      input.target,
      input.label ?? `Alert ${input.id}`,
      input.mode ?? (input.kind === 'search' ? 'search' : 'drop'),
      input.threshold ?? null,
      input.currency ?? null,
      input.emailEnabled ?? 1,
      input.createdAt ?? T0 - 1_000,
      input.nextCheck ?? T0,
      input.initialized ?? 0,
      input.misses ?? 0,
    )
}

function addEvent(
  sqlite: Database,
  input: {
    id: string
    userId: number
    subscriptionId: string
    adId: number
    type: 'new' | 'drop'
    createdAt: number
    dedupeKey: string
  },
): void {
  sqlite
    .query(
      `INSERT INTO alert_events (
         id, user_id, subscription_id, ad_id, type, payload, created_at, read_at,
         in_app, email_status, attempts, retry_at, dedupe_key
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 1, 'pending', 0, 0, ?8)`,
    )
    .run(
      input.id,
      input.userId,
      input.subscriptionId,
      input.adId,
      input.type,
      JSON.stringify({
        title: 'Old ad',
        imageUrl: null,
        amount: 100,
        previous: null,
        currency: 'EUR',
      }),
      input.createdAt,
      input.dedupeKey,
    )
}

function addSession(
  sqlite: Database,
  input: { idHash: string; userId: number; expiresAt: number },
): void {
  sqlite
    .query(
      `INSERT INTO sessions (id_hash, user_id, token_ciphertext, created_at, expires_at, last_seen_at)
       VALUES (?1, ?2, 'ciphertext', ?3, ?4, ?3)`,
    )
    .run(input.idHash, input.userId, T0 - 1_000, input.expiresAt)
}

function fixed(amount: number, currency: 'EUR' | 'MKD' | 'USD' = 'EUR'): Price {
  return { kind: 'fixed', amount, currency, previousAmount: null }
}

const BASE_BADGES: AdBadges = {
  promoted: false,
  highlighted: false,
  company: false,
  isNew: false,
  urgent: false,
}

function makeSummary(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  const base: AdSummary = {
    id,
    title: 'BMW 320d',
    price: fixed(10_000),
    imageUrl: `https://reklama5.mk/photos/big/${id}.jpg`,
    imageCount: 1,
    images: [
      {
        small: `https://reklama5.mk/photos/small/${id}.jpg`,
        big: `https://reklama5.mk/photos/big/${id}.jpg`,
      },
    ],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: new Date(T0 - 60 * 60 * 1000).toISOString(),
    dateLabel: null,
    specs: [],
    badges: BASE_BADGES,
  }
  return {
    ...base,
    ...overrides,
    price: { ...base.price, ...overrides.price },
    badges: { ...base.badges, ...overrides.badges },
  }
}

function makeDetail(id: number, overrides: Partial<AdDetail> = {}): AdDetail {
  const summary = makeSummary(id)
  return {
    ...summary,
    description: 'Clean listing description',
    specs: [],
    latitude: null,
    longitude: null,
    locationText: 'Skopje',
    categoryText: 'Cars',
    seller: null,
    originalUrl: `https://reklama5.mk/AdDetails/${id}`,
    videoUrl: null,
    adType: 'sale',
    ...overrides,
    price: { ...summary.price, ...overrides.price },
    badges: { ...summary.badges, ...overrides.badges },
  }
}

function searchResult(items: AdSummary[]): SearchResult {
  return {
    items,
    total: items.length,
    totalPages: 1,
    page: 1,
    pageSize: 45,
    promoted: items.filter((item) => item.badges.promoted),
    organic: items.filter((item) => !item.badges.promoted),
  }
}

function countRows(sqlite: Database, table: string): number {
  const row = sqlite.query(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }
  return Number(row.count)
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function readSubscription(sqlite: Database, id: string) {
  return sqlite
    .query('SELECT initialized, misses, next_check FROM alert_subscriptions WHERE id = ?1')
    .get(id) as { initialized: number; misses: number; next_check: number }
}

describe('alert monitor', () => {
  test('baselines ad subscriptions silently, then alerts on same-currency drops without price history', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 1, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'ad-sub-1',
      userId: 1,
      kind: 'ad',
      target: '101',
      label: 'BMW 320d',
      mode: 'drop',
    })

    const calls: number[] = []
    let detail = makeDetail(101, { price: fixed(100) })
    const deps: AlertMonitorDeps = {
      getAdById: async (id) => {
        calls.push(id)
        return detail
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }

    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls).toEqual([101])
    expect(countRows(sqlite, 'alert_events')).toBe(0)
    expect(readSubscription(sqlite, 'ad-sub-1')).toEqual({
      initialized: 1,
      misses: 0,
      next_check: T0 + AD_POLL_INTERVAL_MS,
    })
    const baseline = sqlite
      .query(
        'SELECT price_amount, price_currency, first_seen_at, last_seen_at FROM alert_observations WHERE subscription_id = ?1 AND ad_id = ?2',
      )
      .get('ad-sub-1', 101) as {
      price_amount: number
      price_currency: string
      first_seen_at: number
      last_seen_at: number
    }
    expect(baseline).toEqual({
      price_amount: 100,
      price_currency: 'EUR',
      first_seen_at: T0,
      last_seen_at: T0,
    })

    const now2 = T0 + AD_POLL_INTERVAL_MS
    detail = makeDetail(101, {
      price: fixed(90),
      specs: [
        { propertyId: 1, label: '<b>Year</b>', value: '2020' },
        { propertyId: 2, label: 'Phone', value: '+389 70 123 456' },
        { propertyId: 3, label: 'Mileage', value: '120.000 km' },
        { propertyId: 4, label: 'Fuel', value: 'Diesel' },
        { propertyId: 5, label: 'Website', value: 'https://reklama5.mk/ad' },
      ],
    })
    await monitorAlertsWithDeps(env, now2, deps)
    const events = sqlite.query('SELECT * FROM alert_events').all() as Array<{
      id: string
      user_id: number
      subscription_id: string
      ad_id: number
      type: string
      payload: string
      created_at: number
      read_at: number | null
      in_app: number
      email_status: string
      attempts: number
      retry_at: number
      dedupe_key: string
    }>
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      user_id: 1,
      subscription_id: 'ad-sub-1',
      ad_id: 101,
      type: 'drop',
      created_at: now2,
      read_at: null,
      in_app: 1,
      email_status: 'pending',
      attempts: 0,
      retry_at: 0,
    })
    expect(events[0]?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
    expect(JSON.parse(events[0]?.payload ?? '{}')).toEqual({
      title: 'BMW 320d',
      imageUrl: 'https://reklama5.mk/photos/big/101.jpg',
      amount: 90,
      previous: 100,
      currency: 'EUR',
      city: 'Skopje',
      category: 'Cars',
      specs: ['Year: 2020', 'Mileage: 120.000 km', 'Fuel: Diesel'],
    })
    expect(countRows(sqlite, 'alert_observations')).toBe(1)
    const dropped = sqlite
      .query(
        'SELECT price_amount, price_currency, first_seen_at, last_seen_at FROM alert_observations WHERE subscription_id = ?1 AND ad_id = ?2',
      )
      .get('ad-sub-1', 101) as {
      price_amount: number
      price_currency: string
      first_seen_at: number
      last_seen_at: number
    }
    expect(dropped).toEqual({
      price_amount: 90,
      price_currency: 'EUR',
      first_seen_at: T0,
      last_seen_at: now2,
    })

    // Same price again is not a new event.
    const now3 = now2 + AD_POLL_INTERVAL_MS
    await monitorAlertsWithDeps(env, now3, deps)
    expect(countRows(sqlite, 'alert_events')).toBe(1)

    // A currency switch overwrites the last observed price but never compares across currencies.
    const now4 = now3 + AD_POLL_INTERVAL_MS
    detail = makeDetail(101, { price: fixed(50, 'USD') })
    await monitorAlertsWithDeps(env, now4, deps)
    expect(countRows(sqlite, 'alert_events')).toBe(1)
    expect(
      sqlite
        .query(
          'SELECT price_amount, price_currency FROM alert_observations WHERE subscription_id = ?1',
        )
        .get('ad-sub-1'),
    ).toEqual({ price_amount: 50, price_currency: 'USD' })

    const now5 = now4 + AD_POLL_INTERVAL_MS
    detail = makeDetail(101, { price: fixed(40, 'USD') })
    await monitorAlertsWithDeps(env, now5, deps)
    const afterCurrency = sqlite
      .query("SELECT payload, type FROM alert_events WHERE type = 'drop' ORDER BY created_at ASC")
      .all() as Array<{ payload: string; type: string }>
    expect(afterCurrency).toHaveLength(2)
    expect(JSON.parse(afterCurrency[1]?.payload ?? '{}')).toMatchObject({
      amount: 40,
      previous: 50,
      currency: 'USD',
    })
  })

  test('search baseline alerts only fresh organic discoveries and suppresses reposts, promotions and old listings', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 2, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'search-sub-1',
      userId: 2,
      kind: 'search',
      target: 'cat=24&q=bmw',
      label: 'BMW saved',
      mode: 'search',
    })
    const calls: SearchParams[] = []
    const deps: AlertMonitorDeps = {
      getAdById: async () => {
        throw new Error('unexpected ad lookup')
      },
      searchAds: async (params) => {
        calls.push(params)
        return searchResult(items)
      },
    }
    let items: AdSummary[] = [
      makeSummary(1, {
        title: 'BMW 320d',
        imageUrl: 'https://reklama5.mk/photos/big/car-1.jpg',
        publishedAt: new Date(T0 - 60 * 60 * 1000).toISOString(),
      }),
      makeSummary(2, {
        title: 'Promoted BMW',
        publishedAt: new Date(T0 - 60 * 60 * 1000).toISOString(),
        badges: { ...BASE_BADGES, promoted: true },
      }),
      makeSummary(3, {
        title: 'Old BMW',
        publishedAt: new Date(T0 - 72 * 60 * 60 * 1000).toISOString(),
      }),
    ]

    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      q: 'bmw',
      categoryId: 24,
      sort: 'newest',
      page: 1,
      priceTo: null,
    })
    expect(countRows(sqlite, 'alert_events')).toBe(0)
    expect(countRows(sqlite, 'alert_observations')).toBe(3)
    expect(readSubscription(sqlite, 'search-sub-1')).toEqual({
      initialized: 1,
      misses: 0,
      next_check: T0 + SEARCH_POLL_INTERVAL_MS,
    })

    const now2 = T0 + SEARCH_POLL_INTERVAL_MS
    items = [
      makeSummary(1, {
        title: 'BMW 320d',
        imageUrl: 'https://reklama5.mk/photos/big/car-1.jpg',
        publishedAt: new Date(T0 - 60 * 60 * 1000).toISOString(),
      }),
      makeSummary(4, {
        title: 'BMW X3',
        imageUrl: 'https://reklama5.mk/photos/big/car-4.jpg',
        cityId: 2,
        cityName: 'Bitola',
        price: fixed(15_000),
        specs: ['<b>2021</b>', 'Diesel', 'https://evil.test/a', '180.000 km', 'Fourth'],
        publishedAt: new Date(now2 - 60 * 1000).toISOString(),
      }),
      makeSummary(5, {
        title: 'Promoted new',
        publishedAt: new Date(now2 - 60 * 1000).toISOString(),
        badges: { ...BASE_BADGES, promoted: true },
      }),
      makeSummary(6, {
        title: 'Old new',
        publishedAt: new Date(now2 - 48 * 60 * 60 * 1000).toISOString(),
      }),
      makeSummary(7, {
        title: 'BMW 320d',
        imageUrl: 'https://reklama5.mk/photos/small/car-1.jpg',
        cityId: 1,
        cityName: 'Skopje',
        price: fixed(9000),
        publishedAt: new Date(now2 - 60 * 1000).toISOString(),
      }),
      makeSummary(8, {
        title: 'BMW 320d',
        imageUrl: 'https://reklama5.mk/photos/big/car-8.jpg',
        cityId: 1,
        cityName: 'Skopje',
        price: fixed(9500),
        publishedAt: new Date(now2 - 60 * 1000).toISOString(),
      }),
    ]
    await monitorAlertsWithDeps(env, now2, deps)
    expect(calls).toHaveLength(2)
    expect(calls[1]?.priceTo).toBeNull()
    const events = sqlite
      .query('SELECT ad_id, type, payload, dedupe_key FROM alert_events ORDER BY ad_id ASC')
      .all() as Array<{ ad_id: number; type: string; payload: string; dedupe_key: string }>
    expect(events.map((event) => event.ad_id)).toEqual([4, 8])
    expect(events.map((event) => event.type)).toEqual(['new', 'new'])
    expect(JSON.parse(events[0]?.payload ?? '{}')).toEqual({
      title: 'BMW X3',
      imageUrl: 'https://reklama5.mk/photos/big/car-4.jpg',
      amount: 15_000,
      previous: null,
      currency: 'EUR',
      city: 'Bitola',
      category: 'Cars',
      specs: ['2021', 'Diesel', '180.000 km'],
    })
    expect(events[0]?.dedupe_key).not.toBe(events[1]?.dedupe_key)
    expect(countRows(sqlite, 'alert_observations')).toBe(8)
  })

  test('search price budgets use one bounded unpriced companion query and detect crossings', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 3, emailEnabled: 0, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'budget-sub-1',
      userId: 3,
      kind: 'search',
      target: 'cat=24&priceTo=10000&q=bmw',
      label: 'BMW under 10k',
      mode: 'search',
    })
    const calls: SearchParams[] = []
    let mainItems: AdSummary[] = [makeSummary(10, { title: 'Audi under', price: fixed(9000) })]
    let companionItems: AdSummary[] = [
      makeSummary(11, { title: 'Audi over', price: fixed(12_000) }),
    ]
    const deps: AlertMonitorDeps = {
      getAdById: async () => {
        throw new Error('unexpected ad lookup')
      },
      searchAds: async (params) => {
        calls.push(params)
        return searchResult(params.priceTo === 10_000 ? mainItems : companionItems)
      },
    }

    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({ priceTo: 10_000, sort: 'newest', page: 1 })
    expect(calls[1]).toMatchObject({ priceTo: null, sort: 'newest', page: 1, q: 'bmw' })
    expect(countRows(sqlite, 'alert_events')).toBe(0)
    expect(countRows(sqlite, 'alert_observations')).toBe(2)
    expect(readSubscription(sqlite, 'budget-sub-1')).toMatchObject({ initialized: 1, misses: 0 })

    const now2 = T0 + SEARCH_POLL_INTERVAL_MS
    mainItems = [
      makeSummary(10, { title: 'Audi under', price: fixed(9000) }),
      makeSummary(11, { title: 'Audi over', price: fixed(9500) }),
      makeSummary(12, {
        title: 'Audi deal',
        price: fixed(5000),
        publishedAt: new Date(now2 - 60 * 1000).toISOString(),
      }),
    ]
    companionItems = [makeSummary(13, { title: 'Audi far over', price: fixed(15_000) })]
    await monitorAlertsWithDeps(env, now2, deps)
    expect(calls).toHaveLength(4)
    const events = sqlite
      .query(
        'SELECT ad_id, type, payload, in_app, email_status FROM alert_events ORDER BY ad_id ASC',
      )
      .all() as Array<{
      ad_id: number
      type: string
      payload: string
      in_app: number
      email_status: string
    }>
    expect(events.map((event) => [event.ad_id, event.type])).toEqual([
      [11, 'budget'],
      [12, 'new'],
    ])
    expect(JSON.parse(events[0]?.payload ?? '{}')).toEqual({
      title: 'Audi over',
      imageUrl: 'https://reklama5.mk/photos/big/11.jpg',
      amount: 9500,
      previous: 12_000,
      currency: 'EUR',
      city: 'Skopje',
      category: 'Cars',
    })
    expect(events[0]).toMatchObject({ in_app: 1, email_status: 'disabled' })
    expect(
      sqlite
        .query(
          'SELECT ad_id, price_amount FROM alert_observations WHERE subscription_id = ?1 ORDER BY ad_id ASC',
        )
        .all('budget-sub-1'),
    ).toEqual([
      { ad_id: 10, price_amount: 9000 },
      { ad_id: 11, price_amount: 9500 },
      { ad_id: 12, price_amount: 5000 },
      { ad_id: 13, price_amount: 15_000 },
    ])
  })

  test('groups identical ad targets across users into one request', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 1, updatedAt: T0 })
    addUser(sqlite, { id: 2, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'shared-1',
      userId: 1,
      kind: 'ad',
      target: '500',
      mode: 'drop',
    })
    addSubscription(sqlite, {
      id: 'shared-2',
      userId: 2,
      kind: 'ad',
      target: '500',
      mode: 'change',
    })
    const calls: number[] = []
    const deps: AlertMonitorDeps = {
      getAdById: async (id) => {
        calls.push(id)
        return makeDetail(id, { price: fixed(500) })
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls).toEqual([500])
    expect(countRows(sqlite, 'alert_observations')).toBe(2)
    expect(readSubscription(sqlite, 'shared-1').initialized).toBe(1)
    expect(readSubscription(sqlite, 'shared-2').initialized).toBe(1)
  })

  test('caps total requests and schedules due work fairly across users', async () => {
    const { sqlite, env } = setup()
    for (let user = 1; user <= 4; user += 1) {
      addUser(sqlite, { id: user, updatedAt: T0 })
      for (let index = 1; index <= 8; index += 1) {
        const target = user * 1000 + index
        addSubscription(sqlite, {
          id: `fair-${user}-${index}`,
          userId: user,
          kind: 'ad',
          target: String(target),
          mode: 'drop',
        })
      }
    }
    const calls: number[] = []
    const deps: AlertMonitorDeps = {
      getAdById: async (id) => {
        calls.push(id)
        return makeDetail(id, { price: fixed(1000) })
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls).toHaveLength(MAX_REQUESTS_PER_RUN)
    expect(new Set(calls).size).toBe(MAX_REQUESTS_PER_RUN)
    const processedByUser = sqlite
      .query(
        `SELECT user_id, COUNT(*) AS count
         FROM alert_subscriptions
         WHERE next_check > ?1
         GROUP BY user_id
         ORDER BY user_id ASC`,
      )
      .all(T0) as Array<{ user_id: number; count: number }>
    expect(processedByUser).toEqual([
      { user_id: 1, count: 5 },
      { user_id: 2, count: 5 },
      { user_id: 3, count: 5 },
      { user_id: 4, count: 5 },
    ])
    const remaining = sqlite
      .query('SELECT COUNT(*) AS count FROM alert_subscriptions WHERE next_check <= ?1')
      .get(T0) as { count: number }
    expect(Number(remaining.count)).toBe(32 - MAX_REQUESTS_PER_RUN)

    const callsAfterFirst = calls.length
    await monitorAlertsWithDeps(env, T0, deps)
    expect(calls.length).toBe(callsAfterFirst + 12)
    expect(
      Number(
        (
          sqlite
            .query('SELECT COUNT(*) AS count FROM alert_subscriptions WHERE next_check <= ?1')
            .get(T0) as { count: number }
        ).count,
      ),
    ).toBe(0)
  })

  test('backs off missing/errored ads without alerts, then resets on success', async () => {
    const { sqlite, env } = setup()
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      addUser(sqlite, { id: 1, updatedAt: T0 })
      addSubscription(sqlite, {
        id: 'retry-ad',
        userId: 1,
        kind: 'ad',
        target: '200',
        mode: 'drop',
      })
      let mode: 'ok' | 'throw' | 'missing' = 'ok'
      let price = 500
      const deps: AlertMonitorDeps = {
        getAdById: async () => {
          if (mode === 'throw') throw new Error('upstream failed')
          if (mode === 'missing') return null
          return makeDetail(200, { price: fixed(price) })
        },
        searchAds: async () => {
          throw new Error('unexpected search')
        },
      }
      await monitorAlertsWithDeps(env, T0, deps)
      expect(readSubscription(sqlite, 'retry-ad')).toEqual({
        initialized: 1,
        misses: 0,
        next_check: T0 + AD_POLL_INTERVAL_MS,
      })

      const now2 = T0 + AD_POLL_INTERVAL_MS
      mode = 'throw'
      await monitorAlertsWithDeps(env, now2, deps)
      expect(readSubscription(sqlite, 'retry-ad')).toEqual({
        initialized: 1,
        misses: 1,
        next_check: now2 + RETRY_BASE_MS,
      })
      expect(countRows(sqlite, 'alert_events')).toBe(0)

      const now3 = now2 + RETRY_BASE_MS
      mode = 'missing'
      await monitorAlertsWithDeps(env, now3, deps)
      expect(readSubscription(sqlite, 'retry-ad')).toEqual({
        initialized: 1,
        misses: 2,
        next_check: now3 + RETRY_BASE_MS * 2,
      })
      expect(countRows(sqlite, 'alert_events')).toBe(0)

      const now4 = now3 + RETRY_BASE_MS * 2
      mode = 'ok'
      price = 450
      await monitorAlertsWithDeps(env, now4, deps)
      expect(readSubscription(sqlite, 'retry-ad')).toEqual({
        initialized: 1,
        misses: 0,
        next_check: now4 + AD_POLL_INTERVAL_MS,
      })
      const event = sqlite.query('SELECT type, payload FROM alert_events').get() as {
        type: string
        payload: string
      }
      expect(event.type).toBe('drop')
      expect(JSON.parse(event.payload)).toMatchObject({ amount: 450, previous: 500 })
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('backs off search errors and recovers on the next successful baseline', async () => {
    const { sqlite, env } = setup()
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      addUser(sqlite, { id: 4, updatedAt: T0 })
      addSubscription(sqlite, {
        id: 'retry-search',
        userId: 4,
        kind: 'search',
        target: 'q=audi',
        mode: 'search',
      })
      let fail = true
      const deps: AlertMonitorDeps = {
        getAdById: async () => null,
        searchAds: async () => {
          if (fail) throw new Error('search failed')
          return searchResult([])
        },
      }
      await monitorAlertsWithDeps(env, T0, deps)
      expect(readSubscription(sqlite, 'retry-search')).toEqual({
        initialized: 0,
        misses: 1,
        next_check: T0 + RETRY_BASE_MS,
      })
      const now2 = T0 + RETRY_BASE_MS
      fail = false
      await monitorAlertsWithDeps(env, now2, deps)
      expect(readSubscription(sqlite, 'retry-search')).toEqual({
        initialized: 1,
        misses: 0,
        next_check: now2 + SEARCH_POLL_INTERVAL_MS,
      })
      expect(countRows(sqlite, 'alert_events')).toBe(0)
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('prevents overlapping monitor runs with a D1 lease', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 1, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'lease-sub',
      userId: 1,
      kind: 'ad',
      target: '300',
      mode: 'drop',
    })
    let releaseAd!: (detail: AdDetail | null) => void
    const adPromise = new Promise<AdDetail | null>((resolve) => {
      releaseAd = resolve
    })
    let started!: () => void
    const startedPromise = new Promise<void>((resolve) => {
      started = resolve
    })
    let callsA = 0
    let callsB = 0
    const depsA: AlertMonitorDeps = {
      getAdById: async () => {
        callsA += 1
        started()
        return adPromise
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    const depsB: AlertMonitorDeps = {
      getAdById: async () => {
        callsB += 1
        return makeDetail(300, { price: fixed(100) })
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    const runA = monitorAlertsWithDeps(env, T0, depsA)
    await startedPromise
    await monitorAlertsWithDeps(env, T0, depsB)
    expect(callsB).toBe(0)
    releaseAd(makeDetail(300, { price: fixed(1234) }))
    await runA
    expect(callsA).toBe(1)
    expect(readSubscription(sqlite, 'lease-sub').initialized).toBe(1)
    expect(
      sqlite.query('SELECT lease_owner, lease_until FROM alert_monitor_state WHERE id = 1').get(),
    ).toEqual({
      lease_owner: null,
      lease_until: 0,
    })
  })

  test('cleans old observations/events and stale accounts without touching active accounts', async () => {
    const { sqlite, env, counters } = setup()
    const now = T0
    addUser(sqlite, { id: 10, updatedAt: now - STALE_ACCOUNT_MS - 1000 })
    addSubscription(sqlite, {
      id: 'stale-sub',
      userId: 10,
      kind: 'ad',
      target: '901',
      nextCheck: now + 100_000,
    })
    addEvent(sqlite, {
      id: 'stale-event',
      userId: 10,
      subscriptionId: 'stale-sub',
      adId: 901,
      type: 'new',
      createdAt: now - 1000,
      dedupeKey: 'stale-event-key',
    })
    sqlite
      .query(
        `INSERT INTO alert_observations (
           subscription_id, ad_id, price_kind, price_amount, price_currency, first_seen_at, last_seen_at
         ) VALUES ('stale-sub', 901, 'fixed', 1, 'EUR', ?1, ?1)`,
      )
      .run(now - 1000)

    addUser(sqlite, { id: 11, updatedAt: now - STALE_ACCOUNT_MS - 1000 })
    addSession(sqlite, {
      idHash: 'active-session',
      userId: 11,
      expiresAt: now + 24 * 60 * 60 * 1000,
    })
    addSubscription(sqlite, {
      id: 'active-sub',
      userId: 11,
      kind: 'ad',
      target: '902',
      nextCheck: now + 100_000,
    })
    addEvent(sqlite, {
      id: 'active-old-event',
      userId: 11,
      subscriptionId: 'active-sub',
      adId: 902,
      type: 'new',
      createdAt: now - EVENT_RETENTION_MS - 1000,
      dedupeKey: 'active-old-event-key',
    })
    addEvent(sqlite, {
      id: 'active-recent-event',
      userId: 11,
      subscriptionId: 'active-sub',
      adId: 902,
      type: 'new',
      createdAt: now - 1000,
      dedupeKey: 'active-recent-event-key',
    })
    sqlite
      .query(
        `INSERT INTO alert_observations (
           subscription_id, ad_id, price_kind, price_amount, price_currency, first_seen_at, last_seen_at
         ) VALUES ('active-sub', 902, 'fixed', 1, 'EUR', ?1, ?1)`,
      )
      .run(now - OBSERVATION_RETENTION_MS - 1000)
    sqlite
      .query(
        `INSERT INTO alert_observations (
           subscription_id, ad_id, price_kind, price_amount, price_currency, first_seen_at, last_seen_at
         ) VALUES ('active-sub', 903, 'fixed', 1, 'EUR', ?1, ?1)`,
      )
      .run(now - 1000)

    addUser(sqlite, { id: 12, updatedAt: now })
    addSubscription(sqlite, {
      id: 'fresh-sub',
      userId: 12,
      kind: 'ad',
      target: '904',
      nextCheck: now + 100_000,
    })
    const deps: AlertMonitorDeps = {
      getAdById: async () => {
        throw new Error('unexpected ad lookup')
      },
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    await monitorAlertsWithDeps(env, now, deps)

    expect(sqlite.query('SELECT user_id FROM alert_users ORDER BY user_id ASC').all()).toEqual([
      { user_id: 11 },
      { user_id: 12 },
    ])
    expect(sqlite.query('SELECT id FROM alert_subscriptions ORDER BY id ASC').all()).toEqual([
      { id: 'active-sub' },
      { id: 'fresh-sub' },
    ])
    expect(sqlite.query('SELECT id FROM alert_events').all()).toEqual([
      { id: 'active-recent-event' },
    ])
    expect(
      sqlite
        .query('SELECT subscription_id, ad_id FROM alert_observations ORDER BY ad_id ASC')
        .all(),
    ).toEqual([{ subscription_id: 'active-sub', ad_id: 903 }])
    expect(counters.statements).toBeLessThanOrEqual(7)
  })

  test('does not treat pre-subscription listings entering via reorder as new', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 21, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'pre-sub',
      userId: 21,
      kind: 'search',
      target: 'q=bmw',
      mode: 'search',
      createdAt: T0,
      nextCheck: T0,
    })
    let items: AdSummary[] = [
      makeSummary(201, {
        title: 'Baseline BMW',
        imageUrl: 'https://reklama5.mk/photos/big/base.jpg',
        publishedAt: new Date(T0 - 2 * 60 * 60 * 1000).toISOString(),
      }),
    ]
    const deps: AlertMonitorDeps = {
      getAdById: async () => null,
      searchAds: async () => searchResult(items),
    }
    await monitorAlertsWithDeps(env, T0, deps)
    expect(countRows(sqlite, 'alert_events')).toBe(0)

    const now2 = T0 + SEARCH_POLL_INTERVAL_MS
    items = [
      ...items,
      makeSummary(202, {
        title: 'Pre-subscription listing',
        imageUrl: 'https://reklama5.mk/photos/big/pre.jpg',
        publishedAt: new Date(T0 - 30_000).toISOString(),
      }),
      makeSummary(203, {
        title: 'Post-subscription listing',
        imageUrl: 'https://reklama5.mk/photos/big/post.jpg',
        publishedAt: new Date(T0 + 5 * 60 * 1000).toISOString(),
      }),
    ]
    await monitorAlertsWithDeps(env, now2, deps)
    const events = sqlite
      .query('SELECT ad_id, type FROM alert_events ORDER BY ad_id ASC')
      .all() as Array<{
      ad_id: number
      type: string
    }>
    expect(events).toEqual([{ ad_id: 203, type: 'new' }])
    expect(countRows(sqlite, 'alert_observations')).toBe(3)
  })

  test('logs only safe error classification, never raw upstream error messages', async () => {
    const { sqlite, env } = setup()
    const logs: string[] = []
    const errorSpy = spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logs.push(args.map((arg) => String(arg)).join(' '))
    })
    try {
      addUser(sqlite, { id: 22, updatedAt: T0 })
      addSubscription(sqlite, {
        id: 'error-log-sub',
        userId: 22,
        kind: 'ad',
        target: '404',
        mode: 'drop',
      })
      const deps: AlertMonitorDeps = {
        getAdById: async () => {
          const error = new Error('RAW_UPSTREAM_SECRET <html>bad gateway</html>')
          Object.assign(error, { code: 'UPSTREAM_HTTP' })
          throw error
        },
        searchAds: async () => {
          throw new Error('unexpected search')
        },
      }
      await monitorAlertsWithDeps(env, T0, deps)
      const joined = logs.join('\n')
      expect(joined).not.toContain('RAW_UPSTREAM_SECRET')
      expect(joined).not.toContain('<html>')
      expect(joined).toContain('UPSTREAM_HTTP')
      expect(readSubscription(sqlite, 'error-log-sub').misses).toBe(1)
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('bounds D1 statements and batches upserts for 200 grouped ad subscriptions', async () => {
    const { sqlite, env, counters } = setup()
    for (let user = 1; user <= 200; user += 1) {
      addUser(sqlite, { id: user, updatedAt: T0 })
      addSubscription(sqlite, {
        id: `bulk-ad-${user}`,
        userId: user,
        kind: 'ad',
        target: '777',
        mode: 'drop',
      })
    }
    const deps: AlertMonitorDeps = {
      getAdById: async () => makeDetail(777, { price: fixed(100) }),
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    await monitorAlertsWithDeps(env, T0, deps)
    expect(counters.statements).toBeLessThanOrEqual(MAX_D1_CALLS_PER_RUN)
    expect(counters.statements).toBeGreaterThanOrEqual(400)
    expect(counters.batches).toBeGreaterThanOrEqual(5)
    expect(
      Number(
        (
          sqlite
            .query('SELECT COUNT(*) AS count FROM alert_subscriptions WHERE initialized = 1')
            .get() as { count: number }
        ).count,
      ),
    ).toBe(200)
    expect(countRows(sqlite, 'alert_observations')).toBe(200)
    expect(countRows(sqlite, 'alert_events')).toBe(0)
  })

  test('bounds D1 statements for large search groups and resumes fairly on later runs', async () => {
    const { sqlite, env, counters } = setup()
    for (let user = 1; user <= 20; user += 1) {
      addUser(sqlite, { id: user, updatedAt: T0 })
      addSubscription(sqlite, {
        id: `bulk-search-${user}`,
        userId: user,
        kind: 'search',
        target: `q=query-${user}`,
        mode: 'search',
      })
    }
    const deps: AlertMonitorDeps = {
      getAdById: async () => null,
      searchAds: async (params) => {
        const numeric = Number(params.q.replace('query-', ''))
        return searchResult(
          Array.from({ length: 45 }, (_, index) =>
            makeSummary(numeric * 1000 + index, {
              title: `Listing ${numeric}-${index}`,
              imageUrl: `https://reklama5.mk/photos/big/${numeric}-${index}.jpg`,
              publishedAt: new Date(T0 - 60 * 60 * 1000).toISOString(),
            }),
          ),
        )
      },
    }
    let previousProcessed = 0
    for (let run = 0; run < 5; run += 1) {
      counters.statements = 0
      counters.batches = 0
      // oxlint-disable-next-line eslint/no-await-in-loop -- runs are sequential to verify budget resumption
      await monitorAlertsWithDeps(env, T0, deps)
      expect(counters.statements).toBeLessThanOrEqual(MAX_D1_CALLS_PER_RUN)
      expect(counters.batches).toBeGreaterThan(0)
      const processed = Number(
        (
          sqlite
            .query('SELECT COUNT(*) AS count FROM alert_subscriptions WHERE initialized = 1')
            .get() as { count: number }
        ).count,
      )
      expect(processed).toBeGreaterThan(previousProcessed)
      previousProcessed = processed
      if (processed === 20) break
    }
    expect(previousProcessed).toBe(20)
    expect(countRows(sqlite, 'alert_observations')).toBe(900)
  })

  test('detects fixed MKD budget crossings for EUR searches and normalizes companion thresholds', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 25, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'mkd-budget',
      userId: 25,
      kind: 'search',
      target: 'cat=24&priceTo=10000&q=bmw',
      label: 'BMW under 10k EUR',
      mode: 'search',
    })
    let mainItems: AdSummary[] = []
    let companionItems: AdSummary[] = [
      makeSummary(30, {
        title: 'MKD over budget',
        imageUrl: 'https://reklama5.mk/photos/big/30.jpg',
        price: fixed(620000, 'MKD'),
      }),
      makeSummary(31, {
        title: 'MKD under equivalent budget',
        imageUrl: 'https://reklama5.mk/photos/big/31.jpg',
        price: fixed(610000, 'MKD'),
      }),
      makeSummary(32, {
        title: 'USD unsupported by default',
        imageUrl: 'https://reklama5.mk/photos/big/32.jpg',
        price: fixed(50000, 'USD'),
      }),
    ]
    const deps: AlertMonitorDeps = {
      getAdById: async () => null,
      searchAds: async (params) =>
        searchResult(params.priceTo === 10000 ? mainItems : companionItems),
    }
    await monitorAlertsWithDeps(env, T0, deps)
    expect(countRows(sqlite, 'alert_events')).toBe(0)
    expect(
      sqlite
        .query(
          'SELECT ad_id, price_amount, price_currency FROM alert_observations WHERE subscription_id = ?1 ORDER BY ad_id',
        )
        .all('mkd-budget'),
    ).toEqual([{ ad_id: 30, price_amount: 620000, price_currency: 'MKD' }])

    const now2 = T0 + SEARCH_POLL_INTERVAL_MS
    mainItems = [
      makeSummary(30, {
        title: 'MKD over budget',
        imageUrl: 'https://reklama5.mk/photos/big/30.jpg',
        price: fixed(615000, 'MKD'),
      }),
    ]
    companionItems = []
    await monitorAlertsWithDeps(env, now2, deps)
    const event = sqlite.query('SELECT type, payload FROM alert_events').get() as {
      type: string
      payload: string
    }
    expect(event.type).toBe('budget')
    expect(JSON.parse(event.payload)).toEqual({
      title: 'MKD over budget',
      imageUrl: 'https://reklama5.mk/photos/big/30.jpg',
      amount: 615000,
      previous: 620000,
      currency: 'MKD',
      city: 'Skopje',
      category: 'Cars',
    })
    expect(
      sqlite
        .query(
          'SELECT price_amount, price_currency FROM alert_observations WHERE subscription_id = ?1 AND ad_id = ?2',
        )
        .get('mkd-budget', 30),
    ).toEqual({ price_amount: 615000, price_currency: 'MKD' })
  })

  test('keeps repeated real transitions in-app for the same subscription', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 26, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'repeat-sub',
      userId: 26,
      kind: 'ad',
      target: '880',
      mode: 'change',
    })
    let price = 100
    const deps: AlertMonitorDeps = {
      getAdById: async () => makeDetail(880, { price: fixed(price) }),
      searchAds: async () => {
        throw new Error('unexpected search')
      },
    }
    await monitorAlertsWithDeps(env, T0, deps)
    const now2 = T0 + AD_POLL_INTERVAL_MS
    price = 90
    await monitorAlertsWithDeps(env, now2, deps)
    const now3 = now2 + AD_POLL_INTERVAL_MS
    price = 100
    await monitorAlertsWithDeps(env, now3, deps)
    const now4 = now3 + AD_POLL_INTERVAL_MS
    price = 90
    await monitorAlertsWithDeps(env, now4, deps)
    const events = sqlite
      .query('SELECT type, payload, in_app, dedupe_key FROM alert_events ORDER BY created_at ASC')
      .all() as Array<{ type: string; payload: string; in_app: number; dedupe_key: string }>
    expect(events.map((event) => event.type)).toEqual(['drop', 'rise', 'drop'])
    expect(events.map((event) => event.in_app)).toEqual([1, 1, 1])
    expect(JSON.parse(events[0]?.payload ?? '{}')).toEqual(JSON.parse(events[2]?.payload ?? '{}'))
    expect(new Set(events.map((event) => event.dedupe_key)).size).toBe(3)
  })

  test('still suppresses duplicate in-app events across overlapping subscriptions', async () => {
    const { sqlite, env } = setup()
    addUser(sqlite, { id: 27, updatedAt: T0 })
    addSubscription(sqlite, {
      id: 'overlap-1',
      userId: 27,
      kind: 'search',
      target: 'q=bmw-one',
      mode: 'search',
    })
    addSubscription(sqlite, {
      id: 'overlap-2',
      userId: 27,
      kind: 'search',
      target: 'q=bmw-two',
      mode: 'search',
    })
    let items: AdSummary[] = []
    const deps: AlertMonitorDeps = {
      getAdById: async () => null,
      searchAds: async () => searchResult(items),
    }
    await monitorAlertsWithDeps(env, T0, deps)
    const now2 = T0 + SEARCH_POLL_INTERVAL_MS
    items = [
      makeSummary(500, {
        title: 'Shared new listing',
        imageUrl: 'https://reklama5.mk/photos/big/500.jpg',
        publishedAt: new Date(T0 + 5 * 60 * 1000).toISOString(),
      }),
    ]
    await monitorAlertsWithDeps(env, now2, deps)
    const events = sqlite
      .query('SELECT ad_id, type, in_app, email_status FROM alert_events ORDER BY in_app DESC')
      .all() as Array<{ ad_id: number; type: string; in_app: number; email_status: string }>
    expect(events).toEqual([
      { ad_id: 500, type: 'new', in_app: 1, email_status: 'pending' },
      { ad_id: 500, type: 'new', in_app: 0, email_status: 'pending' },
    ])
  })

  test('fails closed when the monitor lease cannot be acquired', async () => {
    const { sqlite, env } = setup()
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      addUser(sqlite, { id: 28, updatedAt: T0 })
      addSubscription(sqlite, {
        id: 'fail-closed-sub',
        userId: 28,
        kind: 'ad',
        target: '992',
        mode: 'drop',
      })
      sqlite.exec('DROP TABLE alert_monitor_state')
      let calls = 0
      const deps: AlertMonitorDeps = {
        getAdById: async () => {
          calls += 1
          return makeDetail(992, { price: fixed(100) })
        },
        searchAds: async () => {
          throw new Error('unexpected search')
        },
      }
      await monitorAlertsWithDeps(env, T0, deps)
      expect(calls).toBe(0)
      expect(countRows(sqlite, 'alert_observations')).toBe(0)
      expect(countRows(sqlite, 'alert_events')).toBe(0)
      expect(readSubscription(sqlite, 'fail-closed-sub').initialized).toBe(0)
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('service-normalized placeholder prices are observed as negotiable and do not fire drop or budget alerts', async () => {
    const { sqlite, env } = setup()
    const originalFetch = globalThis.fetch
    let adPrice = '10000'
    let searchMainPrice = '12000'
    try {
      clearMemoryCache()
      globalThis.fetch = Object.assign(
        async (input: RequestInfo | URL) => {
          const rawUrl =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
          const url = new URL(rawUrl)
          if (url.pathname.endsWith('/GetCategories')) {
            return jsonResponse({
              status: true,
              values: [
                {
                  id: 1,
                  parentId: null,
                  title: 'Моторни возила',
                  rank: 1,
                  level: 1,
                  hasChilds: true,
                },
                {
                  id: 24,
                  parentId: 1,
                  title: 'Автомобили',
                  rank: 1,
                  level: 2,
                  hasChilds: false,
                },
              ],
            })
          }
          if (url.pathname.endsWith('/GetCities')) {
            return jsonResponse({ status: true, values: [] })
          }
          if (url.pathname.includes('/GetAdById/')) {
            return jsonResponse({
              status: true,
              values: [
                {
                  adId: 101,
                  title: 'BMW 320d',
                  price: adPrice,
                  currencyType: '€',
                  cityId: 1,
                  fullCityText: 'Скопје',
                  fullCategoryName: 'Моторни возила / Автомобили',
                  description: '',
                  mainImage: 'https://reklama5.mk/photos/big/car.jpg',
                  largeImageList: [],
                  smallImageList: [],
                  adProperties: [],
                },
              ],
              userDetails: [],
            })
          }
          if (url.pathname.endsWith('/Search')) {
            const hasPriceTo = url.searchParams.get('priceTo') !== null
            return jsonResponse({
              status: true,
              totalAds: hasPriceTo ? 1 : 0,
              totalPages: 1,
              values: hasPriceTo
                ? [
                    {
                      id: 202,
                      title: 'BMW 320d',
                      price: searchMainPrice,
                      currency: '€',
                      categoryId: 24,
                      mainImage: 'https://reklama5.mk/photos/big/car-202.jpg',
                      createdDate: '2026-12-15T10:00:00',
                    },
                  ]
                : [],
            })
          }
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        },
        { preconnect: () => undefined },
      ) as unknown as typeof fetch

      addUser(sqlite, { id: 30, updatedAt: T0 })
      addSubscription(sqlite, {
        id: 'placeholder-ad',
        userId: 30,
        kind: 'ad',
        target: '101',
        mode: 'drop',
      })
      addSubscription(sqlite, {
        id: 'placeholder-budget',
        userId: 30,
        kind: 'search',
        target: 'q=bmw&priceTo=10000',
        mode: 'search',
      })
      const deps: AlertMonitorDeps = { getAdById, searchAds }

      await monitorAlertsWithDeps(env, T0, deps)
      expect(countRows(sqlite, 'alert_events')).toBe(0)
      expect(
        sqlite
          .query(
            'SELECT subscription_id, ad_id, price_kind, price_amount FROM alert_observations ORDER BY subscription_id, ad_id',
          )
          .all(),
      ).toEqual([
        { subscription_id: 'placeholder-ad', ad_id: 101, price_kind: 'fixed', price_amount: 10000 },
        {
          subscription_id: 'placeholder-budget',
          ad_id: 202,
          price_kind: 'fixed',
          price_amount: 12000,
        },
      ])

      // Simulate cache expiry between poll intervals, then observe placeholder fixed prices.
      clearMemoryCache()
      adPrice = '13'
      searchMainPrice = '13'
      await monitorAlertsWithDeps(env, T0 + AD_POLL_INTERVAL_MS, deps)
      expect(countRows(sqlite, 'alert_events')).toBe(0)
      expect(
        sqlite
          .query(
            'SELECT subscription_id, ad_id, price_kind, price_amount FROM alert_observations ORDER BY subscription_id, ad_id',
          )
          .all(),
      ).toEqual([
        {
          subscription_id: 'placeholder-ad',
          ad_id: 101,
          price_kind: 'negotiable',
          price_amount: null,
        },
        {
          subscription_id: 'placeholder-budget',
          ad_id: 202,
          price_kind: 'negotiable',
          price_amount: null,
        },
      ])
    } finally {
      globalThis.fetch = originalFetch
      clearMemoryCache()
    }
  })
})
