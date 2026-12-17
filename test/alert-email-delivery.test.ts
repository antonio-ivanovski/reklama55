import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import {
  deliverAlerts as runDelivery,
  hashRecipientAddress,
  MAX_DELIVERY_ATTEMPTS,
} from '#/server/notifications/email.server'
import { verifyUnsubscribeToken } from '#/server/notifications/unsubscribe.server'

import {
  createAlertEnv,
  createAlertTestDb,
  readAlertEvent,
  seedAlertEvent,
  seedAlertSubscription,
  seedAlertUser,
  TEST_EMAIL,
  TEST_SITE_URL,
  type AlertTestDb,
} from './alert-email-helpers'

const databases: AlertTestDb[] = []
function freshDb(): AlertTestDb {
  const fixture = createAlertTestDb()
  databases.push(fixture)
  return fixture
}

afterEach(() => {
  for (const fixture of databases.splice(0)) fixture.close()
})

// December in Europe/Skopje is UTC+1: 08:00Z is 09:00 local.
const DIGEST_TIME = Date.UTC(2026, 11, 16, 8, 0, 0)
const BEFORE_DIGEST = Date.UTC(2026, 11, 16, 7, 55, 0)
const NEXT_DAY_DIGEST = Date.UTC(2026, 11, 17, 8, 0, 0)
const FIVE_MINUTES = 5 * 60 * 1000

function deliverAlerts(env: Env, now: number) {
  return runDelivery(env, () => now)
}

function extractUnsubscribeTokens(text: string): string[] {
  const matches = text.match(
    /https:\/\/reklama55\.test\/api\/notifications\/unsubscribe\?token=([A-Za-z0-9._~-]+)/g,
  )
  const tokens = new Set<string>()
  for (const match of matches ?? []) {
    const token = match.split('token=')[1]
    if (token) tokens.add(token)
  }
  return [...tokens]
}

describe('deliverAlerts configuration and quiet hours', () => {
  test('is a no-op dry run when sender, site URL or email binding is absent', async () => {
    const { db } = freshDb()
    const { env: seedEnv } = createAlertEnv(db)
    await seedAlertUser(seedEnv)
    const subId = await seedAlertSubscription(seedEnv)
    await seedAlertEvent(seedEnv, { id: 'event-dry', subscriptionId: subId })

    const variants: Array<Record<string, unknown>> = [
      { ALERT_FROM: undefined },
      { ALERT_SITE_URL: undefined },
      { EMAIL: undefined },
      { ALERT_SITE_URL: 'not a url' },
      { ALERT_SITE_URL: 'http://reklama55.test' },
      { ALERT_FROM: 'not-an-email' },
    ]
    for (const overrides of variants) {
      const { env, sent } = createAlertEnv(db, { overrides })
      await deliverAlerts(env, DIGEST_TIME)
      expect(sent.length).toBe(0)
    }
    const event = await readAlertEvent(seedEnv, 'event-dry')
    expect(event?.email_status).toBe('pending')
    expect(event?.attempts).toBe(0)
  })

  test('waits for 09:00 Skopje, includes unsubscribe links and sends later updates the same day', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, locale: 'mk' })
    const subId = await seedAlertSubscription(env, {
      id: 'sub-1',
      userId: 1,
      label: 'Watched bike',
    })
    await seedAlertEvent(env, {
      id: 'event-1',
      userId: 1,
      subscriptionId: subId,
      adId: 1001,
      type: 'drop',
      payload: {
        title: 'Bicycle',
        imageUrl: 'https://reklama5.mk/photos/medium/bike.jpg',
        amount: 900,
        previous: 1200,
        currency: 'EUR',
        city: 'Скопје',
        category: 'Bikes',
        specs: ['Alloy frame', '21 gears'],
      },
    })

    await deliverAlerts(env, BEFORE_DIGEST)
    expect(sent.length).toBe(0)
    expect((await readAlertEvent(env, 'event-1'))?.email_status).toBe('pending')

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    const message = sent[0]!
    expect(message.to).toBe(TEST_EMAIL)
    expect(message.from).toEqual({ name: 'reklama55', email: 'alerts@reklama55.test' })
    expect(message.subject).toBe('1 ново известување · reklama55')
    expect(message.html).toContain('Bicycle')
    expect(message.html).toContain('https://reklama5.mk/photos/medium/bike.jpg')
    expect(message.html).toContain('Скопје')
    expect(message.html).toContain('Alloy frame')
    expect(message.html).toContain('Беше 1.200 €')
    expect(message.html).toContain('−25%')
    expect(message.headers?.['Content-Language']).toBe('mk')
    expect(message.headers?.['List-Unsubscribe']).toMatch(
      /^<https:\/\/reklama55\.test\/api\/notifications\/unsubscribe\?token=[^>]+>$/,
    )
    expect(message.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    const tokens = extractUnsubscribeTokens(message.text ?? '')
    expect(tokens.length).toBe(2)
    const payloads = await Promise.all(tokens.map((token) => verifyUnsubscribeToken(env, token)))
    expect(
      payloads
        .map((payload) => payload?.scope)
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['all', 'sub'])
    expect(payloads.find((payload) => payload?.scope === 'sub')?.sid).toBe(subId)
    expect(payloads.find((payload) => payload?.scope === 'sub')?.uid).toBe(1)
    expect(message.text).toContain('https://reklama55.test/mk/account?tab=notifications')

    const firstEvent = await readAlertEvent(env, 'event-1')
    expect(firstEvent).toEqual({
      id: 'event-1',
      email_status: 'sent',
      attempts: 1,
      retry_at: DIGEST_TIME + 10 * 60 * 1000,
      in_app: 1,
      read_at: null,
    })

    await seedAlertEvent(env, {
      id: 'event-2',
      userId: 1,
      subscriptionId: subId,
      adId: 1002,
      type: 'target',
      createdAt: DIGEST_TIME + FIVE_MINUTES,
    })
    await deliverAlerts(env, Date.UTC(2026, 11, 16, 12, 0, 0))
    expect(sent.length).toBe(2)
    expect((await readAlertEvent(env, 'event-2'))?.email_status).toBe('sent')

    await deliverAlerts(env, NEXT_DAY_DIGEST)
    expect(sent.length).toBe(2)
    expect(sent[1]?.html).toContain('Test listing title')
    expect((await readAlertEvent(env, 'event-2'))?.email_status).toBe('sent')
  })

  test('renders each user in their own locale', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, email: 'mk@example.test', locale: 'mk' })
    await seedAlertUser(env, { userId: 2, email: 'en@example.test', locale: 'en' })
    const subMk = await seedAlertSubscription(env, { id: 'sub-mk', userId: 1 })
    const subEn = await seedAlertSubscription(env, { id: 'sub-en', userId: 2 })
    await seedAlertEvent(env, { id: 'event-mk', userId: 1, subscriptionId: subMk })
    await seedAlertEvent(env, { id: 'event-en', userId: 2, subscriptionId: subEn })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(2)
    const mkMessage = sent.find((message) => message.to === 'mk@example.test')
    const enMessage = sent.find((message) => message.to === 'en@example.test')
    expect(mkMessage?.html).toContain('lang="mk"')
    expect(enMessage?.html).toContain('lang="en"')
    expect(mkMessage?.headers?.['Content-Language']).toBe('mk')
    expect(enMessage?.headers?.['Content-Language']).toBe('en')
    expect(extractUnsubscribeTokens(mkMessage?.text ?? '').length).toBe(2)
    expect(extractUnsubscribeTokens(enMessage?.text ?? '').length).toBe(2)
  })

  test('summer: stops at 22:00 and resumes at 09:00 local even for legacy immediate users', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { locale: 'en', immediate: 1 })
    const subId = await seedAlertSubscription(env)
    const afterCutoff = Date.UTC(2026, 6, 1, 20)
    await seedAlertEvent(env, {
      id: 'event-late',
      subscriptionId: subId,
      createdAt: afterCutoff,
    })

    await deliverAlerts(env, afterCutoff)
    await deliverAlerts(env, Date.UTC(2026, 6, 2, 6, 59))
    expect(sent.length).toBe(0)
    const pendingEvent = await readAlertEvent(env, 'event-late')
    expect(pendingEvent?.email_status).toBe('pending')
    expect(pendingEvent?.attempts).toBe(0)
    await deliverAlerts(env, Date.UTC(2026, 6, 2, 7))
    expect(sent.length).toBe(1)
    expect((await readAlertEvent(env, 'event-late'))?.email_status).toBe('sent')
  })

  test('drains overnight overflow in bounded batches despite old daily claims', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, email: 'backlog@example.test', locale: 'en' })
    await seedAlertUser(env, { userId: 2, email: 'fresh@example.test', locale: 'en' })
    const backlogSub = await seedAlertSubscription(env, {
      id: 'sub-backlog',
      userId: 1,
    })
    const freshSub = await seedAlertSubscription(env, { id: 'sub-fresh', userId: 2 })
    await env.DB.prepare('INSERT INTO alert_email_state (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('digest:1:2026-12-16', '2026-12-16', DIGEST_TIME)
      .run()
    for (let index = 0; index < 55; index += 1) {
      await seedAlertEvent(env, {
        id: `event-backlog-${index}`,
        userId: 1,
        subscriptionId: backlogSub,
        createdAt: index + 1,
        dedupeKey: `dedupe:backlog:${index}`,
      })
    }
    await seedAlertEvent(env, {
      id: 'event-fresh',
      userId: 2,
      subscriptionId: freshSub,
      createdAt: 100,
      payload: { title: 'Fresh eligible listing' },
    })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    expect((await readAlertEvent(env, 'event-backlog-19'))?.email_status).toBe('sent')
    expect((await readAlertEvent(env, 'event-backlog-20'))?.email_status).toBe('pending')
    await deliverAlerts(env, DIGEST_TIME + FIVE_MINUTES)
    expect(sent.find((message) => message.to === 'fresh@example.test')?.html).toContain(
      'Fresh eligible listing',
    )
    await deliverAlerts(env, DIGEST_TIME + 2 * FIVE_MINUTES)
    expect((await readAlertEvent(env, 'event-backlog-54'))?.email_status).toBe('sent')
  })

  test('releases claims without spending an attempt if processing crosses 22:00', async () => {
    const { env, sent } = createAlertEnv(freshDb().db)
    await seedAlertUser(env)
    const subscriptionId = await seedAlertSubscription(env)
    await seedAlertEvent(env, { id: 'late', subscriptionId })
    const close = Date.UTC(2026, 11, 16, 21)
    let reads = 0
    await runDelivery(env, () => (++reads < 3 ? close - 1 : close))
    expect(sent).toHaveLength(0)
    expect(await readAlertEvent(env, 'late')).toMatchObject({
      email_status: 'pending',
      attempts: 0,
      retry_at: close - 1,
    })
    await deliverAlerts(env, NEXT_DAY_DIGEST)
    expect(sent).toHaveLength(1)
  })
})

describe('deliverAlerts immediate prices and grouping', () => {
  test('groups overnight price and search events per recipient regardless of legacy preference', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, immediate: 1 })
    await seedAlertUser(env, { userId: 2, email: 'digest@example.test', immediate: 0 })
    const sub1 = await seedAlertSubscription(env, { id: 'sub-1', userId: 1 })
    const sub2 = await seedAlertSubscription(env, { id: 'sub-2', userId: 2 })
    await seedAlertEvent(env, {
      id: 'price-1',
      userId: 1,
      subscriptionId: sub1,
      adId: 11,
      type: 'drop',
      payload: { title: 'Immediate price drop', amount: 80, previous: 100, currency: 'EUR' },
    })
    await seedAlertEvent(env, {
      id: 'nonprice-1',
      userId: 1,
      subscriptionId: sub1,
      adId: 12,
      type: 'new',
      createdAt: 2000,
      payload: { title: 'Digest-only result', amount: 50, previous: null, currency: 'EUR' },
    })
    await seedAlertEvent(env, {
      id: 'price-2',
      userId: 2,
      subscriptionId: sub2,
      adId: 13,
      type: 'drop',
      payload: { title: 'Not immediate', amount: 80, previous: 100, currency: 'EUR' },
    })

    const early = Date.UTC(2026, 11, 16, 6, 0, 0)
    await deliverAlerts(env, early)
    expect(sent.length).toBe(0)
    expect((await readAlertEvent(env, 'price-1'))?.email_status).toBe('pending')
    expect((await readAlertEvent(env, 'nonprice-1'))?.email_status).toBe('pending')
    expect((await readAlertEvent(env, 'price-2'))?.email_status).toBe('pending')

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(2)
    const user1Digest = sent.find(
      (message) => message.to === TEST_EMAIL && message.html?.includes('Digest-only result'),
    )
    const user2Digest = sent.find(
      (message) => message.to === 'digest@example.test' && message.html?.includes('Not immediate'),
    )
    expect(user1Digest).toBeDefined()
    expect(user1Digest?.html).toContain('Immediate price drop')
    expect(user2Digest).toBeDefined()
    expect((await readAlertEvent(env, 'nonprice-1'))?.email_status).toBe('sent')
    expect((await readAlertEvent(env, 'price-2'))?.email_status).toBe('sent')
  })

  test('sends immediate added price alerts after the 09:00 cutoff', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, immediate: 1, locale: 'en' })
    const subId = await seedAlertSubscription(env, { id: 'sub-added' })
    const afterCutoff = DIGEST_TIME + FIVE_MINUTES
    await seedAlertEvent(env, {
      id: 'event-added',
      subscriptionId: subId,
      type: 'added',
      createdAt: afterCutoff,
      payload: {
        title: 'Price just added',
        amount: 120,
        previous: null,
        currency: 'EUR',
      },
    })

    await deliverAlerts(env, afterCutoff + FIVE_MINUTES)
    expect(sent.length).toBe(1)
    expect(sent[0]?.subject).toContain('Price added: Price just added')
    expect(sent[0]?.html).toContain('Price just added')
    expect((await readAlertEvent(env, 'event-added'))?.email_status).toBe('sent')
  })

  test('groups overlapping saved search results for the same ad into one card', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, locale: 'en' })
    const first = await seedAlertSubscription(env, {
      id: 'sub-search-1',
      userId: 1,
      kind: 'search',
      target: 'q=bike',
      label: 'Bikes',
    })
    const second = await seedAlertSubscription(env, {
      id: 'sub-search-2',
      userId: 1,
      kind: 'search',
      target: 'q=cheap',
      label: 'Cheap bikes',
    })
    await seedAlertEvent(env, {
      id: 'event-s1',
      userId: 1,
      subscriptionId: first,
      adId: 777,
      type: 'new',
      payload: { title: 'Unique road bike', amount: 500, previous: null, currency: 'EUR' },
    })
    await seedAlertEvent(env, {
      id: 'event-s2',
      userId: 1,
      subscriptionId: second,
      adId: 777,
      type: 'new',
      createdAt: 2000,
      payload: { title: 'Unique road bike', amount: 500, previous: null, currency: 'EUR' },
    })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    const message = sent[0]!
    const adUrl = `${TEST_SITE_URL}/en/ad/777`
    expect((message.text ?? '').split(adUrl).length - 1).toBe(1)
    expect(message.html).toContain('Saved searches: Bikes, Cheap bikes')
    expect(message.html).toContain('https://reklama55.test/en/ad/777')
    const tokens = extractUnsubscribeTokens(message.text ?? '')
    expect(tokens.length).toBe(3)
    expect((await readAlertEvent(env, 'event-s1'))?.email_status).toBe('sent')
    expect((await readAlertEvent(env, 'event-s2'))?.email_status).toBe('sent')
  })
})

describe('deliverAlerts retries, suppression and opt-outs', () => {
  test('backs off transient failures and retries the same day', async () => {
    const { db } = freshDb()
    let failureCode: string | null = 'E_RATE_LIMIT_EXCEEDED'
    const { env, sent } = createAlertEnv(db, {
      send: async () => {
        if (failureCode) {
          throw Object.assign(new Error('rate limited'), { code: failureCode })
        }
        return { messageId: 'ok' }
      },
    })
    await seedAlertUser(env)
    const subId = await seedAlertSubscription(env)
    await seedAlertEvent(env, { id: 'event-retry', subscriptionId: subId })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    const failed = await readAlertEvent(env, 'event-retry')
    expect(failed?.email_status).toBe('pending')
    expect(failed?.attempts).toBe(1)
    expect(failed?.retry_at).toBe(DIGEST_TIME + FIVE_MINUTES)
    const stateAfterFailure = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM alert_email_state',
    ).first<{ count: number }>()
    expect(Number(stateAfterFailure?.count)).toBe(0)

    await deliverAlerts(env, DIGEST_TIME + 60_000)
    expect(sent.length).toBe(1)
    expect((await readAlertEvent(env, 'event-retry'))?.attempts).toBe(1)

    failureCode = null
    await deliverAlerts(env, DIGEST_TIME + FIVE_MINUTES)
    expect(sent.length).toBe(2)
    const sentEvent = await readAlertEvent(env, 'event-retry')
    expect(sentEvent?.email_status).toBe('sent')
    expect(sentEvent?.attempts).toBe(2)
  })

  test('marks events failed after maximum retry attempts', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db, {
      send: async () => {
        throw Object.assign(new Error('temporary'), { code: 'E_INTERNAL_SERVER_ERROR' })
      },
    })
    await seedAlertUser(env)
    const subId = await seedAlertSubscription(env)
    await seedAlertEvent(env, { id: 'event-max', subscriptionId: subId })

    let now = DIGEST_TIME
    let event = await readAlertEvent(env, 'event-max')
    for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt += 1) {
      await deliverAlerts(env, now)
      event = await readAlertEvent(env, 'event-max')
      expect(event?.attempts).toBe(attempt)
      if (attempt < MAX_DELIVERY_ATTEMPTS) {
        expect(event?.email_status).toBe('pending')
        now = Number(event?.retry_at)
      }
    }
    expect(event?.email_status).toBe('failed')
    expect(sent.length).toBe(MAX_DELIVERY_ATTEMPTS)
    await deliverAlerts(env, now + 24 * 60 * 60 * 1000)
    expect(sent.length).toBe(MAX_DELIVERY_ATTEMPTS)
  })

  test('suppresses permanent bounces and disables future email events', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db, {
      send: async () => {
        throw Object.assign(new Error('suppressed'), { code: 'E_RECIPIENT_SUPPRESSED' })
      },
    })
    await seedAlertUser(env, { userId: 1, inAppEnabled: 1 })
    const subId = await seedAlertSubscription(env, { id: 'sub-bounce', userId: 1 })
    await seedAlertEvent(env, { id: 'event-bounce', userId: 1, subscriptionId: subId })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    expect((await readAlertEvent(env, 'event-bounce'))?.email_status).toBe('failed')
    const user = await env.DB.prepare(
      'SELECT email_enabled, in_app_enabled FROM alert_users WHERE user_id = 1',
    ).first<{ email_enabled: number; in_app_enabled: number }>()
    expect(user).toEqual({ email_enabled: 0, in_app_enabled: 1 })
    const addressHash = await hashRecipientAddress(TEST_EMAIL)
    const suppression = await env.DB.prepare(
      'SELECT address_hash, reason FROM alert_email_suppressions WHERE address_hash = ?',
    )
      .bind(addressHash)
      .first<{ address_hash: string; reason: string }>()
    expect(suppression).toEqual({ address_hash: addressHash, reason: 'E_RECIPIENT_SUPPRESSED' })

    await seedAlertEvent(env, {
      id: 'event-after-bounce',
      userId: 1,
      subscriptionId: subId,
      createdAt: 2000,
    })
    await deliverAlerts(env, NEXT_DAY_DIGEST)
    expect(sent.length).toBe(1)
    expect((await readAlertEvent(env, 'event-after-bounce'))?.email_status).toBe('disabled')
  })

  test('retries E_DELIVERY_FAILED boundedly without permanent suppression', async () => {
    const { db } = freshDb()
    let failing = true
    const { env, sent } = createAlertEnv(db, {
      send: async () => {
        if (failing) {
          throw Object.assign(new Error('delivery failed'), { code: 'E_DELIVERY_FAILED' })
        }
        return { messageId: 'ok' }
      },
    })
    await seedAlertUser(env)
    const subId = await seedAlertSubscription(env)
    await seedAlertEvent(env, { id: 'event-delivery-failed', subscriptionId: subId })

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    const first = await readAlertEvent(env, 'event-delivery-failed')
    expect(first?.email_status).toBe('pending')
    expect(first?.attempts).toBe(1)
    expect(Number(first?.retry_at)).toBeGreaterThan(DIGEST_TIME)
    const suppressions = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM alert_email_suppressions',
    ).first<{ count: number }>()
    expect(Number(suppressions?.count)).toBe(0)
    const user = await env.DB.prepare(
      'SELECT email_enabled FROM alert_users WHERE user_id = 1',
    ).first<{ email_enabled: number }>()
    expect(user?.email_enabled).toBe(1)

    failing = false
    await deliverAlerts(env, Number(first?.retry_at))
    expect(sent.length).toBe(2)
    expect((await readAlertEvent(env, 'event-delivery-failed'))?.email_status).toBe('sent')
  })

  test('rechecks opt-in and recipient during the atomic claim', async () => {
    const fixture = freshDb()
    const { env: seedEnv } = createAlertEnv(fixture.db)
    await seedAlertUser(seedEnv, { userId: 1 })
    const subId = await seedAlertSubscription(seedEnv, { id: 'sub-race', userId: 1 })
    await seedAlertEvent(seedEnv, { id: 'event-race', subscriptionId: subId })

    let raced = false
    const racingDb = {
      prepare(sql: string) {
        const statement = fixture.db.prepare(sql)
        if (!sql.includes("SET email_status = 'sending'")) return statement
        return {
          bind(...values: unknown[]) {
            const bound = statement.bind(...values)
            return {
              async run() {
                if (!raced) {
                  raced = true
                  await fixture.db
                    .prepare('UPDATE alert_subscriptions SET email_enabled = 0 WHERE id = ?')
                    .bind(subId)
                    .run()
                }
                return bound.run()
              },
            } as unknown as D1PreparedStatement
          },
        } as unknown as D1PreparedStatement
      },
    } as unknown as D1Database
    const { env: racingEnv, sent } = createAlertEnv(racingDb)
    await deliverAlerts(racingEnv, DIGEST_TIME)
    expect(raced).toBe(true)
    expect(sent.length).toBe(0)
    expect((await readAlertEvent(seedEnv, 'event-race'))?.email_status).toBe('pending')
  })

  test('does not retry immediately when provider accepted but finalization fails', async () => {
    const fixture = freshDb()
    const { env: seedEnv } = createAlertEnv(fixture.db)
    await seedAlertUser(seedEnv, { userId: 1 })
    const subId = await seedAlertSubscription(seedEnv, { id: 'sub-finalize', userId: 1 })
    await seedAlertEvent(seedEnv, { id: 'event-finalize', subscriptionId: subId })

    let failedOnce = false
    const flakyDb = {
      prepare(sql: string) {
        const statement = fixture.db.prepare(sql)
        if (!sql.includes("SET email_status = 'sent'")) return statement
        return {
          bind(...values: unknown[]) {
            const bound = statement.bind(...values)
            return {
              async run() {
                if (!failedOnce) {
                  failedOnce = true
                  throw new Error(`finalize failure secret ${TEST_EMAIL} token=abc`)
                }
                return bound.run()
              },
            } as unknown as D1PreparedStatement
          },
        } as unknown as D1PreparedStatement
      },
    } as unknown as D1Database
    const { env, sent } = createAlertEnv(flakyDb)
    const consoleError = spyOn(console, 'error').mockImplementation(() => {})
    try {
      await deliverAlerts(env, DIGEST_TIME)
      expect(sent.length).toBe(1)
      expect(failedOnce).toBe(true)
      const event = await readAlertEvent(seedEnv, 'event-finalize')
      expect(event?.email_status).toBe('sending')
      expect(event?.attempts).toBe(1)
      expect(event?.retry_at).toBe(DIGEST_TIME + 10 * 60 * 1000)
      const logs = JSON.stringify(consoleError.mock.calls)
      expect(logs).not.toContain('secret')
      expect(logs).not.toContain(TEST_EMAIL)
      expect(logs).not.toContain('token=abc')

      await deliverAlerts(env, DIGEST_TIME + 60_000)
      expect(sent.length).toBe(1)
      expect((await readAlertEvent(seedEnv, 'event-finalize'))?.attempts).toBe(1)
    } finally {
      consoleError.mockRestore()
    }
  })

  test('marks events disabled for opted-out users/subscriptions and suppressed addresses', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, emailEnabled: 0 })
    await seedAlertUser(env, { userId: 2, email: 'sub-off@example.test' })
    await seedAlertUser(env, { userId: 3, email: 'suppressed@example.test' })
    const sub1 = await seedAlertSubscription(env, { id: 'sub-1', userId: 1 })
    const sub2 = await seedAlertSubscription(env, { id: 'sub-2', userId: 2, emailEnabled: 0 })
    const sub3 = await seedAlertSubscription(env, { id: 'sub-3', userId: 3 })
    await seedAlertEvent(env, { id: 'event-1', userId: 1, subscriptionId: sub1 })
    await seedAlertEvent(env, { id: 'event-2', userId: 2, subscriptionId: sub2 })
    await seedAlertEvent(env, { id: 'event-3', userId: 3, subscriptionId: sub3 })
    const hash = await hashRecipientAddress('suppressed@example.test')
    await env.DB.prepare(
      'INSERT INTO alert_email_suppressions (address_hash, reason, created_at) VALUES (?, ?, ?)',
    )
      .bind(hash, 'test', DIGEST_TIME)
      .run()

    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(0)
    expect((await readAlertEvent(env, 'event-1'))?.email_status).toBe('disabled')
    expect((await readAlertEvent(env, 'event-2'))?.email_status).toBe('disabled')
    expect((await readAlertEvent(env, 'event-3'))?.email_status).toBe('disabled')
    const user3 = await env.DB.prepare(
      'SELECT email_enabled, in_app_enabled FROM alert_users WHERE user_id = 3',
    ).first<{ email_enabled: number; in_app_enabled: number }>()
    expect(user3).toEqual({ email_enabled: 0, in_app_enabled: 1 })
    // In-app state is never changed by email delivery.
    const event1 = await readAlertEvent(env, 'event-1')
    expect(event1?.in_app).toBe(1)
  })

  test('unsubscribe links produced by delivery work without login and preserve in-app', async () => {
    const { db } = freshDb()
    const { env, sent } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, locale: 'en' })
    const subId = await seedAlertSubscription(env, {
      id: 'sub-link',
      userId: 1,
      label: 'Linked alert',
    })
    await seedAlertEvent(env, {
      id: 'event-link',
      userId: 1,
      subscriptionId: subId,
      adId: 555,
    })
    await deliverAlerts(env, DIGEST_TIME)
    expect(sent.length).toBe(1)
    const tokens = extractUnsubscribeTokens(sent[0]!.text ?? '')
    expect(tokens.length).toBe(2)
    const subToken = await (async () => {
      for (const token of tokens) {
        const payload = await verifyUnsubscribeToken(env, token)
        if (payload?.scope === 'sub') return token
      }
      return null
    })()
    expect(subToken).not.toBeNull()

    const getResponse = await apiApp.fetch(
      new Request(
        `${TEST_SITE_URL}/api/notifications/unsubscribe?token=${encodeURIComponent(subToken!)}`,
      ),
      env,
    )
    expect(getResponse.status).toBe(200)
    const postResponse = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(subToken!)}`,
      }),
      env,
    )
    expect(postResponse.status).toBe(200)
    const sub = await env.DB.prepare('SELECT email_enabled FROM alert_subscriptions WHERE id = ?')
      .bind(subId)
      .first<{ email_enabled: number }>()
    expect(sub?.email_enabled).toBe(0)
    const user = await env.DB.prepare(
      'SELECT email_enabled, in_app_enabled FROM alert_users WHERE user_id = 1',
    ).first<{ email_enabled: number; in_app_enabled: number }>()
    expect(user).toEqual({ email_enabled: 1, in_app_enabled: 1 })
    expect((await readAlertEvent(env, 'event-link'))?.in_app).toBe(1)
  })
})
