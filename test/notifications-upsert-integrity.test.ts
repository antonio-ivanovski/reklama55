import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { apiApp } from '#/server/api/app'
import { createAccountSession } from '#/server/services/account-session.server'

const ORIGIN = 'https://reklama55.test'
const originalFetch = globalThis.fetch
const openDatabases: Database[] = []

afterEach(() => {
  globalThis.fetch = originalFetch
  for (const sqlite of openDatabases.splice(0)) sqlite.close()
})

type SqlParam = string | number | null

function createTestDb() {
  const sqlite = new Database(':memory:')
  openDatabases.push(sqlite)
  sqlite.exec('PRAGMA foreign_keys = ON')
  const migrationsDir = join(import.meta.dir, '..', 'migrations')
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .toSorted()
  for (const file of files) sqlite.exec(readFileSync(join(migrationsDir, file), 'utf8'))

  const makeStatement = (sql: string) => {
    let args: SqlParam[] = []
    const bound = () => args.map((value) => (value === undefined ? null : value))
    const statement = {
      bind(...values: unknown[]) {
        args = values.map((value) =>
          typeof value === 'boolean' ? (value ? 1 : 0) : (value as SqlParam),
        )
        return statement
      },
      async run() {
        const info = sqlite.query(sql).run(...bound())
        return {
          success: true,
          results: [],
          meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
        }
      },
      async first<T>(column?: string) {
        const rows = sqlite.query(sql).all(...bound()) as Array<Record<string, unknown>>
        const row = rows[0]
        if (!row) return null
        if (column) return (row[column] ?? null) as T | null
        return { ...row } as T
      },
      async all<T>() {
        return {
          success: true,
          results: sqlite.query(sql).all(...bound()) as T[],
          meta: { changes: 0 },
        }
      },
    }
    return statement
  }
  const db = {
    prepare(sql: string) {
      return makeStatement(sql)
    },
    async exec(sql: string) {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
  return { db, sqlite }
}

function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Request {
  const request = new Request(url, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: init.body } : {}),
  })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return request
}

function appRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  env?: Env,
): Promise<Response> {
  return Promise.resolve(apiApp.fetch(makeRequest(`${ORIGIN}${path}`, init), env))
}

function mutationHeaders(cookie: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'x-r5-csrf': '1',
    Cookie: cookie,
  }
}

const USER_PAYLOAD = {
  userID: 42,
  name: 'Test User',
  email: 'test@example.com',
  phone: '070000000',
  isEmailVerified: true,
}

function createTestEnv(db: D1Database): Env {
  return {
    DB: db,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    ALERT_FROM: 'alerts@reklama55.example',
    ALERT_SITE_URL: 'https://reklama55.example',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env
}

function mockUpstream(): void {
  const payload = {
    status: true,
    errorCode: 200,
    values: [USER_PAYLOAD],
  }
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/apiWeb/GetUserInfo')) {
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ status: false, errorCode: 404, message: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

interface SubscriptionRow {
  id: string
  user_id: number
  kind: string
  target: string
  label: string
  mode: string
  threshold: number | null
  currency: string | null
  email_enabled: number
  created_at: number
  next_check: number
  initialized: number
  misses: number
}

async function seedSession(env: Env) {
  const created = await createAccountSession(env, { userId: 42, token: 'upstream-token-secret-1' })
  return created.setCookie.split(';')[0]!
}

function seedConfiguredAlert(sqlite: Database): void {
  sqlite
    .query(
      'INSERT INTO alert_users (user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at) VALUES (42, NULL, ?, 1, 1, 0, 1000)',
    )
    .run('mk')
  sqlite
    .query(
      'INSERT INTO alert_subscriptions (id, user_id, kind, target, label, mode, threshold, currency, email_enabled, created_at, next_check, initialized, misses) VALUES (?, 42, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      'sub-configured',
      'ad',
      '777',
      'Configured Bike',
      'target',
      15000,
      'EUR',
      0,
      1234,
      5678,
      1,
      3,
    )
  const eventId = crypto.randomUUID()
  sqlite
    .query(
      'INSERT INTO alert_events (id, user_id, subscription_id, ad_id, type, payload, created_at, read_at, in_app, email_status, attempts, retry_at, dedupe_key) VALUES (?, 42, ?, 777, ?, ?, ?, NULL, 1, ?, 0, 0, ?)',
    )
    .run(
      eventId,
      'sub-configured',
      'target',
      JSON.stringify({
        title: 'Bike',
        imageUrl: null,
        amount: 15000,
        previous: 16000,
        currency: 'EUR',
      }),
      2000,
      'disabled',
      `dedupe:${eventId}`,
    )
  sqlite
    .query(
      'INSERT INTO alert_observations (subscription_id, ad_id, price_amount, price_currency, first_seen_at, last_seen_at) VALUES (?, 777, ?, ?, ?, ?)',
    )
    .run('sub-configured', 14000, 'EUR', 1000, 2000)
}

function subscriptionRow(sqlite: Database, id = 'sub-configured'): SubscriptionRow | null {
  return (
    (sqlite.query('SELECT * FROM alert_subscriptions WHERE id = ?').get(id) as SubscriptionRow) ??
    null
  )
}

function historyCounts(sqlite: Database) {
  const event = sqlite
    .query('SELECT COUNT(*) AS count FROM alert_events WHERE subscription_id = ?')
    .get('sub-configured') as { count: number }
  const observation = sqlite
    .query('SELECT COUNT(*) AS count FROM alert_observations WHERE subscription_id = ?')
    .get('sub-configured') as { count: number }
  return { events: event.count, observations: observation.count }
}

async function postSubscribe(
  env: Env,
  cookie: string,
  input: Record<string, unknown>,
): Promise<Response> {
  return appRequest(
    '/api/v1/account/notifications',
    {
      method: 'POST',
      headers: mutationHeaders(cookie),
      body: JSON.stringify({ action: 'subscribe', locale: 'en', input }),
    },
    env,
  )
}

describe('alert subscription upsert integrity', () => {
  test('stale/default subscribe requests preserve an existing configured alert and its history', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream()
    seedConfiguredAlert(sqlite)
    const history = historyCounts(sqlite)

    const explicitDefault = await postSubscribe(env, cookie, {
      kind: 'ad',
      target: '777',
      label: 'Default Alert',
      mode: 'drop',
      threshold: null,
      currency: 'EUR',
    })
    expect(explicitDefault.status).toBe(200)
    expect(subscriptionRow(sqlite)).toEqual({
      id: 'sub-configured',
      user_id: 42,
      kind: 'ad',
      target: '777',
      label: 'Configured Bike',
      mode: 'target',
      threshold: 15000,
      currency: 'EUR',
      email_enabled: 0,
      created_at: 1234,
      next_check: 5678,
      initialized: 1,
      misses: 3,
    })
    expect(historyCounts(sqlite)).toEqual(history)

    const omittedFields = await postSubscribe(env, cookie, {
      kind: 'ad',
      target: '777',
      label: 'Minimal Alert',
      mode: 'added',
    })
    expect(omittedFields.status).toBe(200)
    expect(subscriptionRow(sqlite)).toEqual({
      id: 'sub-configured',
      user_id: 42,
      kind: 'ad',
      target: '777',
      label: 'Configured Bike',
      mode: 'target',
      threshold: 15000,
      currency: 'EUR',
      email_enabled: 0,
      created_at: 1234,
      next_check: 5678,
      initialized: 1,
      misses: 3,
    })
    expect(historyCounts(sqlite)).toEqual(history)
  })

  test('explicit target reconfiguration updates configuration in place and keeps history', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream()
    seedConfiguredAlert(sqlite)
    const history = historyCounts(sqlite)

    const response = await postSubscribe(env, cookie, {
      kind: 'ad',
      target: '777',
      label: 'Updated Bike',
      mode: 'target',
      threshold: 16500,
      currency: 'EUR',
    })
    expect(response.status).toBe(200)
    expect(subscriptionRow(sqlite)).toEqual({
      id: 'sub-configured',
      user_id: 42,
      kind: 'ad',
      target: '777',
      label: 'Updated Bike',
      mode: 'target',
      threshold: 16500,
      currency: 'EUR',
      email_enabled: 1,
      created_at: 1234,
      next_check: 5678,
      initialized: 1,
      misses: 3,
    })
    expect(historyCounts(sqlite)).toEqual(history)
  })

  test('matching resubscribe re-enables per-alert email without resetting baseline or history', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream()
    seedConfiguredAlert(sqlite)
    const history = historyCounts(sqlite)

    const response = await postSubscribe(env, cookie, {
      kind: 'ad',
      target: '777',
      label: 'Configured Bike',
      mode: 'target',
      threshold: 15000,
      currency: 'EUR',
    })
    expect(response.status).toBe(200)
    expect(subscriptionRow(sqlite)).toEqual({
      id: 'sub-configured',
      user_id: 42,
      kind: 'ad',
      target: '777',
      label: 'Configured Bike',
      mode: 'target',
      threshold: 15000,
      currency: 'EUR',
      email_enabled: 1,
      created_at: 1234,
      next_check: 5678,
      initialized: 1,
      misses: 3,
    })
    expect(historyCounts(sqlite)).toEqual(history)
  })
})
