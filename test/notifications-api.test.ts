import { Database } from 'bun:sqlite'
import { afterEach, describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { apiApp } from '#/server/api/app'
import { decryptRecipient, encryptRecipient } from '#/server/notifications/email.server'
import { createAccountSession } from '#/server/services/account-session.server'

const ORIGIN = 'https://reklama55.test'
const originalFetch = globalThis.fetch
const openDatabases: Database[] = []

afterEach(() => {
  globalThis.fetch = originalFetch
  for (const sqlite of openDatabases.splice(0)) sqlite.close()
})

type SqlParam = string | number | null

function uuid(): string {
  return crypto.randomUUID()
}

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

interface AlertUserRow {
  user_id: number
  email: string | null
  locale: string
  email_enabled: number
  in_app_enabled: number
  immediate: number
  updated_at: number
}

interface AlertSubscriptionRow {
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

interface AlertEventRow {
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
}

function userRow(sqlite: Database, userId = 42): AlertUserRow | null {
  return (
    (sqlite.query('SELECT * FROM alert_users WHERE user_id = ?').get(userId) as AlertUserRow) ??
    null
  )
}

function subscriptionRows(sqlite: Database, userId = 42): AlertSubscriptionRow[] {
  return sqlite
    .query('SELECT * FROM alert_subscriptions WHERE user_id = ? ORDER BY created_at ASC, id ASC')
    .all(userId) as AlertSubscriptionRow[]
}

function subscriptionRow(sqlite: Database, id: string): AlertSubscriptionRow | null {
  return (
    (sqlite
      .query('SELECT * FROM alert_subscriptions WHERE id = ?')
      .get(id) as AlertSubscriptionRow) ?? null
  )
}

function eventRow(sqlite: Database, id: string): AlertEventRow | null {
  return (sqlite.query('SELECT * FROM alert_events WHERE id = ?').get(id) as AlertEventRow) ?? null
}

async function seedAlertUser(
  sqlite: Database,
  env: Env,
  input: {
    userId?: number
    email?: string | null
    emailEnabled?: number
    inAppEnabled?: number
    immediate?: number
    updatedAt?: number
    locale?: string
  } = {},
) {
  const userId = input.userId ?? 42
  const email = input.email === undefined ? 'test@example.com' : input.email
  const encrypted = email ? await encryptRecipient(env, email) : null
  sqlite
    .query(
      'INSERT INTO alert_users (user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      userId,
      encrypted,
      input.locale ?? 'mk',
      input.emailEnabled ?? 1,
      input.inAppEnabled ?? 1,
      input.immediate ?? 0,
      input.updatedAt ?? Date.now(),
    )
}

function seedSubscription(
  sqlite: Database,
  input: {
    id?: string
    userId?: number
    kind?: 'ad' | 'search'
    target?: string
    label?: string
    mode?: string
    threshold?: number | null
    currency?: string | null
    emailEnabled?: number
    createdAt?: number
    nextCheck?: number
    initialized?: number
    misses?: number
  } = {},
): string {
  const id = input.id ?? uuid()
  sqlite
    .query(
      'INSERT INTO alert_subscriptions (id, user_id, kind, target, label, mode, threshold, currency, email_enabled, created_at, next_check, initialized, misses) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      id,
      input.userId ?? 42,
      input.kind ?? 'ad',
      input.target ?? '777',
      input.label ?? 'Bike',
      input.mode ?? (input.kind === 'search' ? 'search' : 'drop'),
      input.threshold ?? null,
      input.currency ?? null,
      input.emailEnabled ?? 1,
      input.createdAt ?? 1000,
      input.nextCheck ?? 1000,
      input.initialized ?? 1,
      input.misses ?? 0,
    )
  return id
}

function seedEvent(
  sqlite: Database,
  input: {
    id?: string
    userId?: number
    subscriptionId: string
    adId?: number
    type?: string
    createdAt?: number
    readAt?: number | null
    inApp?: number
    emailStatus?: string
    payload?: Record<string, unknown>
  },
): string {
  const id = input.id ?? uuid()
  sqlite
    .query(
      'INSERT INTO alert_events (id, user_id, subscription_id, ad_id, type, payload, created_at, read_at, in_app, email_status, attempts, retry_at, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)',
    )
    .run(
      id,
      input.userId ?? 42,
      input.subscriptionId,
      input.adId ?? 777,
      input.type ?? 'drop',
      JSON.stringify(
        input.payload ?? {
          title: 'Bike',
          imageUrl: 'https://cdn.reklama5.mk/image.jpg',
          amount: 15000,
          previous: 18000,
          currency: 'MKD',
          city: 'Skopje',
          category: 'Bicycles',
          specs: ['Frame M', '21 gears'],
        },
      ),
      input.createdAt ?? Date.now(),
      input.readAt ?? null,
      input.inApp ?? 1,
      input.emailStatus ?? 'pending',
      `dedupe:${id}`,
    )
  return id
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

function mutationHeaders(
  cookie: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'x-r5-csrf': '1',
    Cookie: cookie,
    ...extra,
  }
}

const USER_PAYLOAD = {
  userID: 42,
  name: 'Test User',
  email: 'test@example.com',
  phone: '070000000',
  isEmailVerified: true,
}

function createTestEnv(db: D1Database, overrides: Record<string, unknown> = {}): Env {
  return {
    DB: db,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    ALERT_FROM: 'alerts@reklama55.example',
    ALERT_SITE_URL: 'https://reklama55.example',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    ...overrides,
  } as unknown as Env
}

function mockUpstream(state: { payload: unknown; status?: number }) {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/apiWeb/GetUserInfo')) {
        return new Response(JSON.stringify(state.payload), {
          status: state.status ?? 200,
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

function verifiedUpstream(email = 'test@example.com') {
  return {
    payload: {
      status: true,
      errorCode: 200,
      values: [{ ...USER_PAYLOAD, email }],
    },
  }
}

async function seedSession(env: Env, userId = 42, token = 'upstream-token-secret-1') {
  const created = await createAccountSession(env, { userId, token })
  return created.setCookie.split(';')[0]!
}

describe('notifications BFF', () => {
  test('requires a signed-in session for GET and POST', async () => {
    const { db } = createTestDb()
    const env = createTestEnv(db)
    const get = await appRequest('/api/v1/account/notifications', {}, env)
    expect(get.status).toBe(401)
    const post = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(''),
        body: JSON.stringify({ action: 'read' }),
      },
      env,
    )
    expect(post.status).toBe(401)
  })

  test('mere GET does not persist a user or recipient and reflects channel availability', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    const upstream = verifiedUpstream()
    mockUpstream(upstream)

    const verifiedResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    expect(verifiedResponse.status).toBe(200)
    expect(verifiedResponse.headers.get('Cache-Control')).toBe('no-store')
    expect(await verifiedResponse.json()).toEqual({
      preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
      subscriptions: [],
      events: [],
      emailAvailable: true,
    })
    expect(userRow(sqlite)).toBeNull()

    upstream.payload = {
      status: true,
      errorCode: 200,
      values: [{ ...USER_PAYLOAD, isEmailVerified: false }],
    }
    const unverifiedResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    expect(await unverifiedResponse.json()).toEqual({
      preferences: { emailEnabled: false, inAppEnabled: true, immediate: false },
      subscriptions: [],
      events: [],
      emailAvailable: false,
    })
    expect(userRow(sqlite)).toBeNull()

    mockUpstream(verifiedUpstream())
    for (const overrides of [
      { ALERT_FROM: undefined },
      { ALERT_SITE_URL: undefined },
      { ALERT_SITE_URL: 'http://reklama55.example' },
      { ALERT_SITE_URL: 'not-a-url' },
    ]) {
      const unavailableEnv = createTestEnv(db, overrides)
      const cookie2 = await seedSession(unavailableEnv)
      const response = await appRequest(
        '/api/v1/account/notifications',
        { headers: { Cookie: cookie2 } },
        unavailableEnv,
      )
      const state = (await response.json()) as {
        emailAvailable: boolean
        preferences: { emailEnabled: boolean }
      }
      expect(state.emailAvailable).toBe(false)
      expect(state.preferences.emailEnabled).toBe(false)
    }
    expect(userRow(sqlite)).toBeNull()
  })

  test('existing user GET avoids ciphertext rewrites, refreshes periodically, and clears disabled recipients', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    const upstream = verifiedUpstream()
    mockUpstream(upstream)
    const headers = mutationHeaders(cookie)

    const subscribe = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'ad', target: '123', label: 'Bike', mode: 'drop' },
        }),
      },
      env,
    )
    expect(subscribe.status).toBe(200)
    const created = userRow(sqlite)
    expect(created?.email).toBeTruthy()
    expect(await decryptRecipient(env, created!.email!)).toBe('test@example.com')
    const originalCipher = created!.email
    const originalUpdatedAt = created!.updated_at

    await appRequest('/api/v1/account/notifications', { headers: { Cookie: cookie } }, env)
    const afterRoutine = userRow(sqlite)
    expect(afterRoutine?.email).toBe(originalCipher)
    expect(afterRoutine?.updated_at).toBe(originalUpdatedAt)

    // Activity is refreshed when the stored timestamp is old, without re-encrypting.
    const staleAt = Date.now() - 25 * 60 * 60 * 1000
    sqlite.query('UPDATE alert_users SET updated_at = ? WHERE user_id = 42').run(staleAt)
    await appRequest('/api/v1/account/notifications', { headers: { Cookie: cookie } }, env)
    const afterActivity = userRow(sqlite)
    expect(afterActivity?.email).toBe(originalCipher)
    expect(afterActivity?.updated_at).toBeGreaterThan(staleAt)

    // A changed upstream address refreshes the encrypted recipient.
    upstream.payload = {
      status: true,
      errorCode: 200,
      values: [{ ...USER_PAYLOAD, email: 'new@example.com' }],
    }
    await appRequest('/api/v1/account/notifications', { headers: { Cookie: cookie } }, env)
    const afterEmailChange = userRow(sqlite)
    expect(afterEmailChange?.email).toBeTruthy()
    expect(afterEmailChange?.email).not.toBe(originalCipher)
    expect(await decryptRecipient(env, afterEmailChange!.email!)).toBe('new@example.com')

    // Losing verification clears the recipient and cancels queued email.
    const subId = subscriptionRows(sqlite)[0]!.id
    const pendingEvent = seedEvent(sqlite, { subscriptionId: subId, emailStatus: 'pending' })
    upstream.payload = {
      status: true,
      errorCode: 200,
      values: [{ ...USER_PAYLOAD, isEmailVerified: false }],
    }
    const cleared = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    const state = (await cleared.json()) as {
      emailAvailable: boolean
      preferences: { emailEnabled: boolean }
    }
    expect(state.emailAvailable).toBe(false)
    expect(state.preferences.emailEnabled).toBe(false)
    expect(userRow(sqlite)?.email).toBeNull()
    expect(eventRow(sqlite, pendingEvent)?.email_status).toBe('disabled')
  })

  test('availability gained later never opts the user in implicitly', async () => {
    const { db, sqlite } = createTestDb()
    const unavailableEnv = createTestEnv(db, {
      ALERT_FROM: undefined,
      ALERT_SITE_URL: 'https://reklama55.example',
    })
    const cookie = await seedSession(unavailableEnv)
    mockUpstream(verifiedUpstream())

    const subscribe = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'ad', target: '123', label: 'Bike', mode: 'drop' },
        }),
      },
      unavailableEnv,
    )
    expect(subscribe.status).toBe(200)
    const created = userRow(sqlite)
    expect(created?.email).toBeNull()
    expect(created?.email_enabled).toBe(0)
    expect(subscriptionRows(sqlite)[0]?.email_enabled).toBe(1)

    const availableEnv = createTestEnv(db)
    const stateResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      availableEnv,
    )
    const state = (await stateResponse.json()) as {
      emailAvailable: boolean
      preferences: { emailEnabled: boolean; inAppEnabled: boolean; immediate: boolean }
      subscriptions: Array<{ emailEnabled: boolean }>
    }
    expect(state.emailAvailable).toBe(true)
    expect(state.preferences).toEqual({
      emailEnabled: false,
      inAppEnabled: true,
      immediate: false,
    })
    expect(state.subscriptions[0]?.emailEnabled).toBe(false)
    expect(userRow(sqlite)?.email).toBeTruthy()
    expect(userRow(sqlite)?.email_enabled).toBe(0)

    const enable = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(cookie),
        body: JSON.stringify({
          action: 'preferences',
          locale: 'mk',
          preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
        }),
      },
      availableEnv,
    )
    expect(enable.status).toBe(200)
    expect(userRow(sqlite)?.email_enabled).toBe(1)
    const enabledStateResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      availableEnv,
    )
    const enabledState = (await enabledStateResponse.json()) as {
      preferences: { emailEnabled: boolean }
      subscriptions: Array<{ emailEnabled: boolean }>
    }
    expect(enabledState.preferences.emailEnabled).toBe(true)
    expect(enabledState.subscriptions[0]?.emailEnabled).toBe(true)
  })

  test('subscribes, upserts/re-enables, canonicalizes searches, lists state and removes', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream(verifiedUpstream())
    const headers = mutationHeaders(cookie)

    const subscribeAd = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: {
            kind: 'ad',
            target: '123',
            label: 'Bike',
            mode: 'drop',
            threshold: null,
            currency: 'MKD',
          },
        }),
      },
      env,
    )
    expect(subscribeAd.status).toBe(200)
    expect(await subscribeAd.json()).toEqual({ ok: true })
    const first = subscriptionRows(sqlite)[0]!
    expect(first.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    )
    expect(first.target).toBe('123')
    expect(first.kind).toBe('ad')
    expect(first.email_enabled).toBe(1)
    expect(first.initialized).toBe(0)
    expect(first.misses).toBe(0)

    // Disabled subscription is re-enabled in place without creating a duplicate.
    sqlite.query('UPDATE alert_subscriptions SET email_enabled = 0 WHERE id = ?').run(first.id)
    const createdAt = first.created_at
    const resubscribe = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: {
            kind: 'ad',
            target: '123',
            label: 'Updated Bike',
            mode: 'target',
            threshold: 12000,
            currency: 'EUR',
          },
        }),
      },
      env,
    )
    expect(resubscribe.status).toBe(200)
    expect(subscriptionRows(sqlite)).toHaveLength(1)
    const updated = subscriptionRow(sqlite, first.id)!
    expect(updated.label).toBe('Updated Bike')
    expect(updated.mode).toBe('target')
    expect(updated.threshold).toBe(12000)
    expect(updated.currency).toBe('EUR')
    expect(updated.email_enabled).toBe(1)
    expect(updated.created_at).toBe(createdAt)

    const search = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'en',
          input: {
            kind: 'search',
            target: '?page=2&q=bmw&view=rows',
            label: 'BMW',
            mode: 'search',
          },
        }),
      },
      env,
    )
    expect(search.status).toBe(200)
    const searchRow = subscriptionRows(sqlite).find((row) => row.kind === 'search')
    expect(searchRow?.target).toBe('q=bmw')

    const stateResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    const state = (await stateResponse.json()) as {
      subscriptions: Array<{
        id: string
        kind: string
        target: string
        label: string
        emailEnabled: boolean
        threshold?: number | null
        currency?: string | null
      }>
    }
    expect(state.subscriptions).toHaveLength(2)
    expect(state.subscriptions.find((item) => item.kind === 'search')).toMatchObject({
      target: 'q=bmw',
      label: 'BMW',
      emailEnabled: true,
    })

    const remove = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'remove', id: first.id }),
      },
      env,
    )
    expect(remove.status).toBe(200)
    expect(subscriptionRow(sqlite, first.id)).toBeNull()

    const removeAgain = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'remove', id: first.id }),
      },
      env,
    )
    expect(removeAgain.status).toBe(404)
    expect(await removeAgain.json()).toMatchObject({ error: { code: 'ALERT_NOT_FOUND' } })

    const badRemove = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'remove', id: 'not-a-uuid' }),
      },
      env,
    )
    expect(badRemove.status).toBe(400)
  })

  test('validates modes per kind, target threshold/currency, and search targets', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream(verifiedUpstream())
    const headers = mutationHeaders(cookie)

    const postSubscribe = (input: Record<string, unknown>) =>
      appRequest(
        '/api/v1/account/notifications',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'subscribe', locale: 'mk', input }),
        },
        env,
      )

    const badInputs: Array<Record<string, unknown>> = [
      { kind: 'ad', target: '123', label: 'Bad', mode: 'search' },
      { kind: 'search', target: 'q=bmw', label: 'Bad', mode: 'drop' },
      {
        kind: 'search',
        target: 'q=bmw',
        label: 'Bad',
        mode: 'target',
        threshold: 10,
        currency: 'EUR',
      },
      { kind: 'search', target: 'q=bmw', label: 'Bad', mode: 'added' },
      { kind: 'search', target: 'q=bmw', label: 'Bad', mode: 'change' },
      { kind: 'search', target: '', label: 'Empty', mode: 'search' },
      { kind: 'search', target: '   ', label: 'Empty', mode: 'search' },
      { kind: 'search', target: '?page=2&view=rows', label: 'Paging', mode: 'search' },
      { kind: 'search', target: '?sort=price_asc', label: 'Sort only', mode: 'search' },
      {
        kind: 'search',
        target: '?sort=price_asc&page=2&view=grid',
        label: 'Sort only',
        mode: 'search',
      },
      { kind: 'ad', target: '123', label: 'Target', mode: 'target', currency: 'EUR' },
      { kind: 'ad', target: '123', label: 'Target', mode: 'target', threshold: 1000 },
      {
        kind: 'ad',
        target: '123',
        label: 'Target',
        mode: 'target',
        threshold: 1000,
        currency: 'GBP',
      },
      {
        kind: 'ad',
        target: '123',
        label: 'Target',
        mode: 'target',
        threshold: 1000,
        currency: 'UNKNOWN',
      },
      {
        kind: 'ad',
        target: '123',
        label: 'Target',
        mode: 'target',
        threshold: 0,
        currency: 'EUR',
      },
      { kind: 'ad', target: 'abc', label: 'Bad', mode: 'drop' },
    ]
    for (const input of badInputs) {
      const response = await postSubscribe(input)
      expect(response.status).toBe(400)
      expect(await response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    }
    expect(subscriptionRows(sqlite)).toHaveLength(0)
    expect(userRow(sqlite)).toBeNull()

    const validTarget = await postSubscribe({
      kind: 'ad',
      target: '123',
      label: 'Target',
      mode: 'target',
      threshold: 10000,
      currency: 'EUR',
    })
    expect(validTarget.status).toBe(200)

    const sortWithCriteria = await postSubscribe({
      kind: 'search',
      target: '?sort=price_asc&q=bmw',
      label: 'Sorted BMW',
      mode: 'search',
    })
    expect(sortWithCriteria.status).toBe(200)
    expect(subscriptionRows(sqlite).find((row) => row.kind === 'search')?.target).toBe(
      'q=bmw&sort=price_asc',
    )
  })

  test('enforces 20 ad and 10 search limits atomically', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream(verifiedUpstream())
    const headers = mutationHeaders(cookie)

    for (let index = 1; index <= 20; index += 1) {
      const response = await appRequest(
        '/api/v1/account/notifications',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'subscribe',
            locale: 'mk',
            input: {
              kind: 'ad',
              target: String(index),
              label: `Ad ${index}`,
              mode: 'drop',
            },
          }),
        },
        env,
      )
      expect(response.status).toBe(200)
    }
    const overAd = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'ad', target: '21', label: 'Ad 21', mode: 'drop' },
        }),
      },
      env,
    )
    expect(overAd.status).toBe(409)
    expect(await overAd.json()).toMatchObject({ error: { code: 'ALERT_LIMIT_REACHED' } })

    const upsertAtCap = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'ad', target: '1', label: 'Ad 1 updated', mode: 'change' },
        }),
      },
      env,
    )
    expect(upsertAtCap.status).toBe(200)

    for (let index = 1; index <= 10; index += 1) {
      const response = await appRequest(
        '/api/v1/account/notifications',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'subscribe',
            locale: 'mk',
            input: {
              kind: 'search',
              target: `q=item${index}`,
              label: `Search ${index}`,
              mode: 'search',
            },
          }),
        },
        env,
      )
      expect(response.status).toBe(200)
    }
    const overSearch = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'search', target: 'q=item11', label: 'Search 11', mode: 'search' },
        }),
      },
      env,
    )
    expect(overSearch.status).toBe(409)
    expect(subscriptionRows(sqlite)).toHaveLength(30)
  })

  test('updates preferences and cancels pending emails when email is disabled', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream({
      payload: {
        status: true,
        errorCode: 200,
        values: [USER_PAYLOAD, { ...USER_PAYLOAD, userID: 99, email: 'other@example.com' }],
      },
    })
    const headers = mutationHeaders(cookie)

    const subscribe = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'subscribe',
          locale: 'mk',
          input: { kind: 'ad', target: '123', label: 'Bike', mode: 'drop' },
        }),
      },
      env,
    )
    expect(subscribe.status).toBe(200)
    // Ensure the second account's user/subscription exists for isolation checks.
    await seedAlertUser(sqlite, env, { userId: 99, email: 'other@example.com' })
    const otherSub = seedSubscription(sqlite, { userId: 99, target: '999' })
    const ownSub = subscriptionRows(sqlite, 42)[0]!.id
    const pending = seedEvent(sqlite, { subscriptionId: ownSub, emailStatus: 'pending' })
    const sent = seedEvent(sqlite, { subscriptionId: ownSub, emailStatus: 'sent' })
    const failed = seedEvent(sqlite, { subscriptionId: ownSub, emailStatus: 'failed' })
    const otherPending = seedEvent(sqlite, {
      userId: 99,
      subscriptionId: otherSub,
      emailStatus: 'pending',
    })

    const update = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'preferences',
          locale: 'en',
          preferences: { emailEnabled: false, inAppEnabled: false, immediate: true },
        }),
      },
      env,
    )
    expect(update.status).toBe(200)
    expect(await update.json()).toEqual({ ok: true })
    expect(userRow(sqlite)).toMatchObject({
      email_enabled: 0,
      in_app_enabled: 0,
      immediate: 1,
      locale: 'en',
    })
    expect(eventRow(sqlite, pending)?.email_status).toBe('disabled')
    expect(eventRow(sqlite, sent)?.email_status).toBe('sent')
    expect(eventRow(sqlite, failed)?.email_status).toBe('failed')
    expect(eventRow(sqlite, otherPending)?.email_status).toBe('pending')

    const stateResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    const state = (await stateResponse.json()) as {
      preferences: { emailEnabled: boolean; inAppEnabled: boolean; immediate: boolean }
      emailAvailable: boolean
    }
    expect(state.preferences).toEqual({
      emailEnabled: false,
      inAppEnabled: false,
      immediate: true,
    })
    expect(state.emailAvailable).toBe(true)

    const reenable = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'preferences',
          locale: 'en',
          preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
        }),
      },
      env,
    )
    expect(reenable.status).toBe(200)
    expect(userRow(sqlite)?.email_enabled).toBe(1)

    // Preferences requesting email while unavailable do not opt in later and
    // clear any queued email when the verified recipient becomes unavailable.
    const unverifiedEnv = createTestEnv(db)
    mockUpstream({
      payload: {
        status: true,
        errorCode: 200,
        values: [{ ...USER_PAYLOAD, isEmailVerified: false }],
      },
    })
    const pendingWhileCleared = seedEvent(sqlite, {
      subscriptionId: ownSub,
      emailStatus: 'pending',
    })
    const unavailableUpdate = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'preferences',
          locale: 'mk',
          preferences: { emailEnabled: true, inAppEnabled: true, immediate: false },
        }),
      },
      unverifiedEnv,
    )
    expect(unavailableUpdate.status).toBe(200)
    expect(userRow(sqlite)?.email_enabled).toBe(0)
    expect(userRow(sqlite)?.email).toBeNull()
    expect(eventRow(sqlite, pendingWhileCleared)?.email_status).toBe('disabled')
  })

  test('returns inbox events with optional ad context and scopes read updates to the user', async () => {
    const { db, sqlite } = createTestDb()
    const env = createTestEnv(db)
    const cookie = await seedSession(env)
    mockUpstream(verifiedUpstream())
    await seedAlertUser(sqlite, env, { userId: 42, email: 'test@example.com' })
    await seedAlertUser(sqlite, env, { userId: 99, email: 'other@example.com' })
    const subId = seedSubscription(sqlite, { userId: 42, target: '777' })
    const otherSubId = seedSubscription(sqlite, { userId: 99, target: '888' })
    const eventA = seedEvent(sqlite, { subscriptionId: subId, createdAt: 200 })
    const eventB = seedEvent(sqlite, { subscriptionId: subId, createdAt: 300, type: 'rise' })
    const hidden = seedEvent(sqlite, { subscriptionId: subId, createdAt: 400, inApp: 0 })
    const otherEvent = seedEvent(sqlite, {
      userId: 99,
      subscriptionId: otherSubId,
      createdAt: 250,
    })

    const inboxResponse = await appRequest(
      '/api/v1/account/notifications',
      { headers: { Cookie: cookie } },
      env,
    )
    const inbox = (await inboxResponse.json()) as {
      events: Array<{
        id: string
        adId: number
        type: string
        payload: {
          title: string
          imageUrl: string | null
          amount: number | null
          previous: number | null
          currency: string
          city?: string
          category?: string
          specs?: string[]
        }
        createdAt: number
        read: boolean
        subscriptionId: string
      }>
    }
    expect(inbox.events.map((event) => event.id)).toEqual([eventB, eventA])
    expect(inbox.events[0]).toMatchObject({
      id: eventB,
      adId: 777,
      type: 'rise',
      createdAt: 300,
      read: false,
      subscriptionId: subId,
      payload: {
        title: 'Bike',
        imageUrl: 'https://cdn.reklama5.mk/image.jpg',
        amount: 15000,
        previous: 18000,
        currency: 'MKD',
        city: 'Skopje',
        category: 'Bicycles',
        specs: ['Frame M', '21 gears'],
      },
    })
    expect(inbox.events.some((event) => event.id === hidden)).toBe(false)

    const readOne = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'read', id: eventA }),
      },
      env,
    )
    expect(readOne.status).toBe(200)
    expect(eventRow(sqlite, eventA)?.read_at).toBeTruthy()
    expect(eventRow(sqlite, eventB)?.read_at).toBeNull()
    expect(eventRow(sqlite, otherEvent)?.read_at).toBeNull()

    const readAll = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'read' }),
      },
      env,
    )
    expect(readAll.status).toBe(200)
    expect(eventRow(sqlite, eventB)?.read_at).toBeTruthy()
    expect(eventRow(sqlite, hidden)?.read_at).toBeNull()
    expect(eventRow(sqlite, otherEvent)?.read_at).toBeNull()

    const badRead = await appRequest(
      '/api/v1/account/notifications',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'read', id: 'not-a-uuid' }),
      },
      env,
    )
    expect(badRead.status).toBe(400)
  })
})
