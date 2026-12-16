import { afterEach, describe, expect, test } from 'bun:test'

import { decryptSessionToken, encryptSessionToken } from '#/server/account-crypto.server'
import { apiApp } from '#/server/api/app'
import { decryptRecipient, encryptRecipient } from '#/server/notifications/email.server'
import { renderAlertEmail, parseStoredAlertPayload } from '#/server/notifications/templates.server'
import {
  applyUnsubscribe,
  buildUnsubscribeUrl,
  createAllUnsubscribeToken,
  createSubscriptionUnsubscribeToken,
  previewUnsubscribe,
  UNSUBSCRIBE_TOKEN_TTL_MS,
  unsubscribeApp,
  verifyUnsubscribeToken,
} from '#/server/notifications/unsubscribe.server'

import {
  createAlertEnv,
  createAlertTestDb,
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

describe('alert recipient crypto', () => {
  test('encrypts recipients with a key domain-separated from account sessions', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    const encrypted = await encryptRecipient(env, TEST_EMAIL)
    const second = await encryptRecipient(env, TEST_EMAIL)
    expect(encrypted).not.toContain(TEST_EMAIL)
    expect(encrypted).not.toBe(second)
    expect(await decryptRecipient(env, encrypted)).toBe(TEST_EMAIL)
    expect(await decryptRecipient(env, `${encrypted}tampered`)).toBeNull()
    expect(await decryptRecipient(env, 'not-a-cipher')).toBeNull()

    // Domain separation: account session crypto cannot decrypt alert recipients and vice versa.
    const sessionCipher = await encryptSessionToken('upstream-token', env)
    expect(await decryptRecipient(env, sessionCipher)).toBeNull()
    expect(await decryptSessionToken(encrypted, env)).toBeNull()
  })

  test('requires server key material', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db, {
      overrides: { UPSTREAM_PROXY_TOKEN: undefined },
    })
    let caught: unknown
    try {
      await encryptRecipient(env, TEST_EMAIL)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(Error)
  })
})

describe('unsubscribe tokens', () => {
  test('signs and verifies scoped tokens, rejecting tampering and expiry', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    const now = 1_800_000_000_000
    const subToken = await createSubscriptionUnsubscribeToken(env, 42, 'sub-1', now)
    const allToken = await createAllUnsubscribeToken(env, 42, now)

    const subPayload = await verifyUnsubscribeToken(env, subToken, now + 1000)
    expect(subPayload).toEqual({
      v: 1,
      scope: 'sub',
      uid: 42,
      sid: 'sub-1',
      exp: now + UNSUBSCRIBE_TOKEN_TTL_MS,
    })
    const allPayload = await verifyUnsubscribeToken(env, allToken, now + 1000)
    expect(allPayload?.scope).toBe('all')
    expect(allPayload?.sid).toBeUndefined()

    const tampered = `${subToken.slice(0, -1)}${subToken.endsWith('A') ? 'B' : 'A'}`
    expect(await verifyUnsubscribeToken(env, tampered, now + 1000)).toBeNull()
    expect(await verifyUnsubscribeToken(env, `${subToken}.extra`, now + 1000)).toBeNull()
    expect(
      await verifyUnsubscribeToken(env, subToken, now + UNSUBSCRIBE_TOKEN_TTL_MS + 1),
    ).toBeNull()
    expect(await verifyUnsubscribeToken(env, subToken, now + 1000)).not.toBeNull()

    const { env: otherEnv } = createAlertEnv(db, {
      overrides: { UPSTREAM_PROXY_TOKEN: 'a-different-secret-987654' },
    })
    expect(await verifyUnsubscribeToken(otherEnv, subToken, now + 1000)).toBeNull()
    expect(buildUnsubscribeUrl(`${TEST_SITE_URL}/`, subToken)).toContain(
      `${TEST_SITE_URL}/api/notifications/unsubscribe?token=`,
    )
  })
})

describe('alert email templates', () => {
  const links = {
    all: 'https://reklama55.test/api/notifications/unsubscribe?token=ALL',
    manage: 'https://reklama55.test/mk/account',
    bySubscription: {
      'sub-1': 'https://reklama55.test/api/notifications/unsubscribe?token=SUB1',
      'sub-2': 'https://reklama55.test/api/notifications/unsubscribe?token=SUB2',
    },
  }

  test('renders escaped bilingual digest with images, price changes and unsubscribe links', () => {
    const rendered = renderAlertEmail({
      locale: 'mk',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: {
        'sub-1': { id: 'sub-1', kind: 'ad', target: '1001', label: 'Мој оглас <b>' },
      },
      events: [
        {
          id: 'event-1',
          adId: 1001,
          type: 'drop',
          payload: {
            title: 'Bicycle <script>alert(1)</script>',
            imageUrl: 'https://reklama5.mk/photos/medium/bike.jpg',
            amount: 900,
            previous: 1200,
            currency: 'EUR',
          },
          createdAt: 1,
          subscriptionId: 'sub-1',
        },
      ],
      links,
    })

    expect(rendered.subject).toBe('1 ново известување · reklama55')
    expect(rendered.subject).not.toContain('\n')
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(rendered.html).not.toContain('<script>')
    expect(rendered.html).toContain('Мој оглас &lt;b&gt;')
    expect(rendered.html).toContain('https://reklama5.mk/photos/medium/bike.jpg')
    expect(rendered.html).toContain('Пад на цена')
    expect(rendered.html).toContain('900')
    expect(rendered.html).toContain('€')
    expect(rendered.html).toContain('Беше 1.200 €')
    expect(rendered.html).toContain('−25%')
    expect(rendered.html).toContain(links.bySubscription['sub-1']!)
    expect(rendered.html).toContain(links.all)
    expect(rendered.html).toContain(
      'Исклучувањето на известувањата по е-пошта не ги менува вашите поставки за известувања во апликацијата.',
    )
    expect(rendered.html).not.toContain('остануваат активни')
    expect(rendered.html).toContain('1 ново известување: Bicycle')
    expect(rendered.html).toContain('display:none;font-size:1px')
    expect(rendered.text).toContain('Bicycle <script>alert(1)</script>')
    expect(rendered.text).toContain('900 €')
    expect(rendered.text).toContain('Беше 1.200 €')
    expect(rendered.text).toContain(links.bySubscription['sub-1']!)
    expect(rendered.text).toContain(links.all)
  })

  test('renders English immediate price alert and drops unsafe image URLs', () => {
    const rendered = renderAlertEmail({
      locale: 'en',
      kind: 'immediate',
      siteUrl: TEST_SITE_URL,
      subscriptions: {
        'sub-1': { id: 'sub-1', kind: 'ad', target: '2002', label: 'Camera' },
      },
      events: [
        {
          id: 'event-2',
          adId: 2002,
          type: 'target',
          payload: {
            title: 'Camera',
            imageUrl: 'javascript:alert(1)',
            amount: 300,
            previous: null,
            currency: 'USD',
          },
          createdAt: 2,
          subscriptionId: 'sub-1',
        },
      ],
      links,
    })

    expect(rendered.subject).toBe('Target price: Camera · $300')
    expect(rendered.html).toContain('lang="en"')
    expect(rendered.html).toContain('Target price')
    expect(rendered.html).toContain('$300')
    expect(rendered.html).not.toContain('javascript:')
    expect(rendered.html).not.toContain('<img')
    expect(rendered.html).toContain(
      'Unsubscribing from email alerts does not change your in-app notification preferences.',
    )
    expect(rendered.html).not.toContain('In-app notifications stay on.')
    expect(rendered.html).toContain(links.all)
  })

  test('groups overlapping saved-search results for the same ad', () => {
    const rendered = renderAlertEmail({
      locale: 'en',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: {
        'sub-1': { id: 'sub-1', kind: 'search', target: 'q=bike', label: 'Bikes' },
        'sub-2': { id: 'sub-2', kind: 'search', target: 'q=cheap', label: 'Cheap bikes' },
      },
      events: [
        {
          id: 'event-a',
          adId: 777,
          type: 'new',
          payload: {
            title: 'Unique road bike',
            imageUrl: null,
            amount: 500,
            previous: null,
            currency: 'EUR',
          },
          createdAt: 1,
          subscriptionId: 'sub-1',
        },
        {
          id: 'event-b',
          adId: 777,
          type: 'new',
          payload: {
            title: 'Unique road bike',
            imageUrl: null,
            amount: 500,
            previous: null,
            currency: 'EUR',
          },
          createdAt: 2,
          subscriptionId: 'sub-2',
        },
      ],
      links,
    })

    const adUrl = `${TEST_SITE_URL}/en/ad/777`
    expect(rendered.text.split(adUrl).length - 1).toBe(1)
    expect(rendered.html).toContain('Saved searches: Bikes, Cheap bikes')
    expect(rendered.html).toContain(links.bySubscription['sub-1']!)
    expect(rendered.html).toContain(links.bySubscription['sub-2']!)
    expect(rendered.html).toContain(links.all)
  })

  test('uses card count with correct mk/en singular and plural in subject, preheader and heading', () => {
    const searchSubscriptions = {
      'sub-1': { id: 'sub-1', kind: 'search' as const, target: 'q=bike', label: 'Bikes' },
      'sub-2': { id: 'sub-2', kind: 'search' as const, target: 'q=cheap', label: 'Cheap bikes' },
    }
    const overlappingEvents = [
      {
        id: 'event-overlap-1',
        adId: 888,
        type: 'new' as const,
        payload: {
          title: 'Unique road bike',
          imageUrl: null,
          amount: 500,
          previous: null,
          currency: 'EUR',
        },
        createdAt: 1,
        subscriptionId: 'sub-1',
      },
      {
        id: 'event-overlap-2',
        adId: 888,
        type: 'new' as const,
        payload: {
          title: 'Unique road bike',
          imageUrl: null,
          amount: 500,
          previous: null,
          currency: 'EUR',
        },
        createdAt: 2,
        subscriptionId: 'sub-2',
      },
    ]
    const distinctEvents = [
      overlappingEvents[0]!,
      {
        ...overlappingEvents[1]!,
        id: 'event-distinct-2',
        adId: 889,
        payload: { ...overlappingEvents[1]!.payload, title: 'Second bike' },
      },
    ]
    const mkSingleByDedupe = renderAlertEmail({
      locale: 'mk',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: searchSubscriptions,
      events: overlappingEvents,
      links,
    })
    expect(mkSingleByDedupe.subject).toBe('1 ново известување · reklama55')
    expect(mkSingleByDedupe.html).toContain('1 ново известување: Unique road bike')
    expect(mkSingleByDedupe.html).not.toContain('нови известувања')

    const mkPlural = renderAlertEmail({
      locale: 'mk',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: searchSubscriptions,
      events: distinctEvents,
      links,
    })
    expect(mkPlural.subject).toBe('2 нови известувања · reklama55')
    expect(mkPlural.html).toContain('Имате 2 нови известувања')
    expect(mkPlural.html).toContain('2 нови известувања: Unique road bike')
    expect(mkPlural.text).toContain('Имате 2 нови известувања')

    const enSingleByDedupe = renderAlertEmail({
      locale: 'en',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: searchSubscriptions,
      events: overlappingEvents,
      links,
    })
    expect(enSingleByDedupe.subject).toBe('1 new alert · reklama55')
    expect(enSingleByDedupe.html).toContain('1 new alert: Unique road bike')
    expect(enSingleByDedupe.html).not.toContain('new alerts')

    const enPlural = renderAlertEmail({
      locale: 'en',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: searchSubscriptions,
      events: distinctEvents,
      links,
    })
    expect(enPlural.subject).toBe('2 new alerts · reklama55')
    expect(enPlural.html).toContain('You have 2 new alerts')
    expect(enPlural.html).toContain('2 new alerts: Unique road bike')
    expect(enPlural.text).toContain('You have 2 new alerts')
  })

  test('parses stored payloads tolerantly including optional context fields', () => {
    expect(parseStoredAlertPayload('not json').title).toBe('')
    expect(
      parseStoredAlertPayload(
        JSON.stringify({
          title: 'ok',
          imageUrl: 'https://x.test/i.jpg',
          amount: 12.5,
          previous: null,
          currency: 'MKD',
          city: 123,
          category: 'Furniture',
          specs: ['Oak', '  ', 42, 'Oak', '180 cm'],
        }),
      ),
    ).toEqual({
      title: 'ok',
      imageUrl: 'https://x.test/i.jpg',
      amount: 12.5,
      previous: null,
      currency: 'MKD',
      category: 'Furniture',
      specs: ['Oak', '180 cm'],
    })
  })

  test('renders added as price added, sanitizes specs and only allows allowlisted images', () => {
    const rendered = renderAlertEmail({
      locale: 'en',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions: {
        'sub-1': { id: 'sub-1', kind: 'ad', target: '3003', label: 'Dining table' },
        'sub-2': { id: 'sub-2', kind: 'ad', target: '3004', label: 'Sketchy image' },
      },
      events: [
        {
          id: 'event-3',
          adId: 3003,
          type: 'added',
          payload: {
            title: 'Oak dining table',
            imageUrl: 'https://reklama5.mk/photos/medium/table.jpg',
            amount: 180,
            previous: null,
            currency: 'EUR',
            city: 'Bitola',
            category: 'Furniture',
            specs: ['Oak', '<script>x</script>', '6 seats'],
          },
          createdAt: 1,
          subscriptionId: 'sub-1',
        },
        {
          id: 'event-4',
          adId: 3004,
          type: 'rise',
          payload: {
            title: 'Road bike',
            imageUrl: 'https://evil.example/bike.jpg',
            amount: 620,
            previous: 580,
            currency: 'EUR',
          },
          createdAt: 2,
          subscriptionId: 'sub-2',
        },
      ],
      links,
    })

    expect(rendered.html).toContain('Price added')
    expect(rendered.html).not.toContain('New listing')
    expect(rendered.html).toContain('https://reklama5.mk/photos/medium/table.jpg')
    expect(rendered.html).not.toContain('evil.example')
    expect(rendered.html).toContain('Oak')
    expect(rendered.html).toContain('&lt;script&gt;x&lt;/script&gt;')
    expect(rendered.html).not.toContain('<script>x</script>')
    expect(rendered.html).toContain(
      'Bitola · Furniture · Oak · &lt;script&gt;x&lt;/script&gt; · 6 seats',
    )
    expect(rendered.html).toContain('+7%')
  })

  test('keeps a 20-card digest compact enough to avoid clipping', () => {
    const subscriptions: Record<string, { id: string; kind: 'ad'; target: string; label: string }> =
      {}
    const events = Array.from({ length: 20 }, (_, index) => {
      const id = `sub-${index}`
      subscriptions[id] = {
        id,
        kind: 'ad' as const,
        target: String(index + 1),
        label: `Watch ${index}`,
      }
      return {
        id: `event-${index}`,
        adId: 100 + index,
        type: 'drop' as const,
        payload: {
          title: `Listing number ${index}`,
          imageUrl: 'https://reklama5.mk/photos/medium/photo.jpg',
          amount: 100 + index,
          previous: 120 + index,
          currency: 'EUR',
          city: 'Skopje',
          category: 'Parts',
          specs: ['Spec A', 'Spec B', 'Spec C', 'Spec D'],
        },
        createdAt: index,
        subscriptionId: id,
      }
    })
    const rendered = renderAlertEmail({
      locale: 'en',
      kind: 'digest',
      siteUrl: TEST_SITE_URL,
      subscriptions,
      events,
      links: {
        all: `${TEST_SITE_URL}/api/notifications/unsubscribe?token=ALL`,
        manage: `${TEST_SITE_URL}/en/account`,
        bySubscription: Object.fromEntries(
          Object.keys(subscriptions).map((id) => [
            id,
            `${TEST_SITE_URL}/api/notifications/unsubscribe?token=${id}`,
          ]),
        ),
      },
    })
    expect(rendered.html.length).toBeLessThan(100_000)
    expect(rendered.html).toContain('You have 20 new alerts')
  })
})

describe('unsubscribe route and persistence', () => {
  test('GET only confirms; POST disables one subscription email while preserving in-app', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1, locale: 'en' })
    const subId = await seedAlertSubscription(env, {
      id: 'sub-1',
      userId: 1,
      kind: 'ad',
      target: '1001',
      label: 'Watched bike',
    })
    await seedAlertEvent(env, { id: 'event-1', userId: 1, subscriptionId: subId })
    const token = await createSubscriptionUnsubscribeToken(env, 1, subId)

    const getResponse = await apiApp.fetch(
      new Request(
        `${TEST_SITE_URL}/api/notifications/unsubscribe?token=${encodeURIComponent(token)}`,
      ),
      env,
    )
    expect(getResponse.status).toBe(200)
    expect(getResponse.headers.get('cache-control')).toBe('no-store')
    const getHtml = await getResponse.text()
    expect(getHtml).toContain('method="post"')
    expect(getHtml).toContain('Turn off email alerts for this notification?')
    expect(getHtml).toContain('Watched bike')
    expect(getHtml).toContain('This does not change your in-app notification preferences.')
    expect(getHtml).not.toContain('In-app notifications stay on.')

    // A GET (e.g. email scanner prefetch) never mutates state.
    const subBefore = await env.DB.prepare(
      'SELECT email_enabled FROM alert_subscriptions WHERE id = ?',
    )
      .bind(subId)
      .first<{ email_enabled: number }>()
    expect(subBefore?.email_enabled).toBe(1)
    const eventBefore = await env.DB.prepare('SELECT email_status FROM alert_events WHERE id = ?')
      .bind('event-1')
      .first<{ email_status: string }>()
    expect(eventBefore?.email_status).toBe('pending')

    const postResponse = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(token)}`,
      }),
      env,
    )
    expect(postResponse.status).toBe(200)
    expect(await postResponse.text()).toContain('Email alerts turned off')

    const subAfter = await env.DB.prepare(
      'SELECT email_enabled FROM alert_subscriptions WHERE id = ?',
    )
      .bind(subId)
      .first<{ email_enabled: number }>()
    expect(subAfter?.email_enabled).toBe(0)
    const userAfter = await env.DB.prepare(
      'SELECT email_enabled, in_app_enabled FROM alert_users WHERE user_id = 1',
    ).first<{ email_enabled: number; in_app_enabled: number }>()
    expect(userAfter).toEqual({ email_enabled: 1, in_app_enabled: 1 })
    const eventAfter = await env.DB.prepare(
      'SELECT email_status, in_app, read_at FROM alert_events WHERE id = ?',
    )
      .bind('event-1')
      .first<{ email_status: string; in_app: number; read_at: number | null }>()
    expect(eventAfter).toEqual({ email_status: 'disabled', in_app: 1, read_at: null })
  })

  test('all-email unsubscribe preserves individual choices and in-app delivery', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 2, locale: 'mk', inAppEnabled: 1, immediate: 1 })
    const first = await seedAlertSubscription(env, { id: 'sub-a', userId: 2 })
    const second = await seedAlertSubscription(env, {
      id: 'sub-b',
      userId: 2,
      emailEnabled: 0,
      kind: 'search',
      target: 'q=car',
      label: 'Cars',
    })
    await seedAlertEvent(env, { id: 'event-a', userId: 2, subscriptionId: first })
    await seedAlertEvent(env, { id: 'event-b', userId: 2, subscriptionId: second })
    const token = await createAllUnsubscribeToken(env, 2)
    const payload = await verifyUnsubscribeToken(env, token)
    expect(payload?.scope).toBe('all')
    const preview = await previewUnsubscribe(env, payload!)
    expect(preview?.locale).toBe('mk')
    const result = await applyUnsubscribe(env, payload!, 5000)
    expect(result.ok).toBe(true)

    const userRow = await env.DB.prepare(
      'SELECT email_enabled, in_app_enabled, immediate, updated_at FROM alert_users WHERE user_id = 2',
    ).first<{
      email_enabled: number
      in_app_enabled: number
      immediate: number
      updated_at: number
    }>()
    expect(userRow).toEqual({
      email_enabled: 0,
      in_app_enabled: 1,
      immediate: 1,
      updated_at: 5000,
    })
    const subs = await env.DB.prepare(
      'SELECT id, email_enabled FROM alert_subscriptions WHERE user_id = 2 ORDER BY id',
    ).all<{ id: string; email_enabled: number }>()
    expect(subs.results).toEqual([
      { id: 'sub-a', email_enabled: 1 },
      { id: 'sub-b', email_enabled: 0 },
    ])
    const events = await env.DB.prepare(
      'SELECT id, email_status, in_app FROM alert_events WHERE user_id = 2 ORDER BY id',
    ).all<{ id: string; email_status: string; in_app: number }>()
    expect(events.results).toEqual([
      { id: 'event-a', email_status: 'disabled', in_app: 1 },
      { id: 'event-b', email_status: 'disabled', in_app: 1 },
    ])
  })

  test('supports one-click POST via query token and rejects invalid, expired or cross-user tokens', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1 })
    const subId = await seedAlertSubscription(env, { id: 'sub-1', userId: 1 })
    await seedAlertUser(env, { userId: 2, email: 'other@example.test' })
    await seedAlertSubscription(env, { id: 'sub-2', userId: 2 })

    const allToken = await createAllUnsubscribeToken(env, 1)
    const oneClick = await apiApp.fetch(
      new Request(
        `${TEST_SITE_URL}/api/notifications/unsubscribe?token=${encodeURIComponent(allToken)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'List-Unsubscribe=One-Click',
        },
      ),
      env,
    )
    expect(oneClick.status).toBe(200)
    const userOne = await env.DB.prepare(
      'SELECT email_enabled FROM alert_users WHERE user_id = 1',
    ).first<{ email_enabled: number }>()
    expect(userOne?.email_enabled).toBe(0)

    const invalidGet = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe?token=bad`),
      env,
    )
    expect(invalidGet.status).toBe(400)
    const missingPost = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'token=',
      }),
      env,
    )
    expect(missingPost.status).toBe(400)

    const expired = await createSubscriptionUnsubscribeToken(
      env,
      1,
      subId,
      Date.now() - UNSUBSCRIBE_TOKEN_TTL_MS - 1000,
    )
    expect(await verifyUnsubscribeToken(env, expired)).toBeNull()

    // A validly signed token for user 1 naming user 2's subscription must not touch user 2.
    const crossed = await createSubscriptionUnsubscribeToken(env, 1, 'sub-2')
    const crossedResponse = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(crossed)}`,
      }),
      env,
    )
    expect(crossedResponse.status).toBe(400)
    const userTwoSub = await env.DB.prepare(
      'SELECT email_enabled FROM alert_subscriptions WHERE id = ?',
    )
      .bind('sub-2')
      .first<{ email_enabled: number }>()
    expect(userTwoSub?.email_enabled).toBe(1)
  })

  test('rejects oversized unsubscribe POST bodies without mutating state', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    await seedAlertUser(env, { userId: 1 })
    const subId = await seedAlertSubscription(env, { id: 'sub-size', userId: 1 })
    const token = await createSubscriptionUnsubscribeToken(env, 1, subId)
    const response = await apiApp.fetch(
      new Request(`${TEST_SITE_URL}/api/notifications/unsubscribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `token=${encodeURIComponent(token)}&padding=${'a'.repeat(5000)}`,
      }),
      env,
    )
    expect(response.status).toBe(413)
    const sub = await env.DB.prepare('SELECT email_enabled FROM alert_subscriptions WHERE id = ?')
      .bind(subId)
      .first<{ email_enabled: number }>()
    expect(sub?.email_enabled).toBe(1)
  })

  test('route app handles direct requests too', async () => {
    const { db } = freshDb()
    const { env } = createAlertEnv(db)
    const response = await unsubscribeApp.fetch(new Request(`${TEST_SITE_URL}/?token=bad`), env)
    expect(response.status).toBe(400)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
