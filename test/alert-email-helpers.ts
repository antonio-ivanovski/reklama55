import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'

import type { AlertPayload } from '#/lib/notifications'
import { encryptRecipient } from '#/server/notifications/email.server'

export const TEST_SITE_URL = 'https://reklama55.test'
export const TEST_EMAIL = 'user@example.test'
export const TEST_SECRET_ENV = { UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456' } as Env

type SqliteParam = string | number | null

function migrationSql(name: string): string {
  return readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')
}

export interface AlertTestDb {
  db: D1Database
  sqlite: Database
  close: () => void
}

/** In-memory Bun SQLite adapted to the D1 prepared-statement API used by alert delivery. */
export function createAlertTestDb(): AlertTestDb {
  const sqlite = new Database(':memory:')
  sqlite.exec(migrationSql('0002_alerts.sql'))
  sqlite.exec(migrationSql('0004_alert_email_delivery.sql'))

  const makeStatement = (sql: string) => {
    let params: SqliteParam[] = []
    const bound = () => params.map((value) => (value === undefined ? null : value))
    const statement = {
      bind(...values: unknown[]) {
        params = values.map((value) =>
          typeof value === 'boolean' ? (value ? 1 : 0) : (value as SqliteParam),
        )
        return statement
      },
      async first<T>(column?: string): Promise<T | null> {
        const rows = sqlite.query(sql).all(...bound()) as Array<Record<string, unknown>>
        const row = rows[0]
        if (!row) return null
        if (column) return (row[column] ?? null) as T | null
        return { ...row } as T
      },
      async all<T>() {
        const rows = sqlite.query(sql).all(...bound()) as T[]
        return {
          results: rows,
          success: true,
          meta: { changes: 0 },
        } as unknown as D1Result<T>
      },
      async run() {
        const info = sqlite.query(sql).run(...bound())
        return {
          results: [],
          success: true,
          meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) },
        } as unknown as D1Result<unknown>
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
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      const results: unknown[] = []
      for (const statement of statements) results.push(await statement.run())
      return results
    },
  } as unknown as D1Database

  return { db, sqlite, close: () => sqlite.close() }
}

export interface CreateAlertEnvOptions {
  overrides?: Record<string, unknown>
  send?: (message: EmailMessageBuilder) => Promise<EmailSendResult>
}

export function createAlertEnv(db: D1Database, options: CreateAlertEnvOptions = {}) {
  const sent: EmailMessageBuilder[] = []
  const send = async (message: EmailMessageBuilder): Promise<EmailSendResult> => {
    sent.push(message)
    if (options.send) return options.send(message)
    return { messageId: `msg-${sent.length}` }
  }
  const env = {
    DB: db,
    EMAIL: { send },
    ALERT_FROM: 'reklama55 <alerts@reklama55.test>',
    ALERT_SITE_URL: TEST_SITE_URL,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    ...options.overrides,
  } as unknown as Env
  return { env, sent }
}

export async function seedAlertUser(
  env: Env,
  input: {
    userId?: number
    email?: string | null
    locale?: 'mk' | 'en'
    emailEnabled?: number
    inAppEnabled?: number
    immediate?: number
    updatedAt?: number
  } = {},
) {
  const userId = input.userId ?? 1
  const email = input.email === undefined ? TEST_EMAIL : input.email
  const encrypted = email ? await encryptRecipient(env, email) : null
  await env.DB.prepare(
    'INSERT INTO alert_users (user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      userId,
      encrypted,
      input.locale ?? 'mk',
      input.emailEnabled ?? 1,
      input.inAppEnabled ?? 1,
      input.immediate ?? 0,
      input.updatedAt ?? 0,
    )
    .run()
  return encrypted
}

export async function seedAlertSubscription(
  env: Env,
  input: {
    id?: string
    userId?: number
    kind?: 'ad' | 'search'
    target?: string
    label?: string
    mode?: string
    emailEnabled?: number
    createdAt?: number
  } = {},
) {
  const id = input.id ?? '11111111-1111-4111-8111-111111111111'
  await env.DB.prepare(
    'INSERT INTO alert_subscriptions (id, user_id, kind, target, label, mode, threshold, currency, email_enabled, created_at, next_check, initialized, misses) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      id,
      input.userId ?? 1,
      input.kind ?? 'ad',
      input.target ?? '1001',
      input.label ?? 'Watched ad',
      input.mode ?? (input.kind === 'search' ? 'search' : 'drop'),
      null,
      'EUR',
      input.emailEnabled ?? 1,
      input.createdAt ?? 1,
      0,
      0,
      0,
    )
    .run()
  return id
}

export async function seedAlertEvent(
  env: Env,
  input: {
    id: string
    userId?: number
    subscriptionId: string
    adId?: number
    type?: string
    payload?: Partial<AlertPayload>
    createdAt?: number
    inApp?: number
    emailStatus?: string
    attempts?: number
    retryAt?: number
    dedupeKey?: string
  },
) {
  const payload: AlertPayload = {
    title: input.payload?.title ?? 'Test listing title',
    imageUrl: input.payload?.imageUrl ?? 'https://reklama5.mk/photos/medium/image.jpg',
    amount: input.payload?.amount ?? 1200,
    previous: input.payload?.previous ?? 1500,
    currency: input.payload?.currency ?? 'EUR',
    ...(input.payload?.city !== undefined ? { city: input.payload.city } : {}),
    ...(input.payload?.category !== undefined ? { category: input.payload.category } : {}),
    ...(input.payload?.specs !== undefined ? { specs: input.payload.specs } : {}),
  }
  await env.DB.prepare(
    'INSERT INTO alert_events (id, user_id, subscription_id, ad_id, type, payload, created_at, read_at, in_app, email_status, attempts, retry_at, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      input.id,
      input.userId ?? 1,
      input.subscriptionId,
      input.adId ?? 1001,
      input.type ?? 'drop',
      JSON.stringify(payload),
      input.createdAt ?? 1000,
      null,
      input.inApp ?? 1,
      input.emailStatus ?? 'pending',
      input.attempts ?? 0,
      input.retryAt ?? 0,
      input.dedupeKey ?? `dedupe:${input.id}`,
    )
    .run()
}

export async function readAlertEvent(env: Env, id: string) {
  return env.DB.prepare(
    'SELECT id, email_status, attempts, retry_at, in_app, read_at FROM alert_events WHERE id = ?',
  )
    .bind(id)
    .first<{
      id: string
      email_status: string
      attempts: number
      retry_at: number
      in_app: number
      read_at: number | null
    }>()
}
