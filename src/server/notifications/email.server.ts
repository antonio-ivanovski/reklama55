import type { Locale } from '#/lib/domain'

import { decryptRecipient, encryptRecipient, hashRecipientAddress } from './crypto.server'
import { singleLine } from './html.server'
import {
  normalizeAlertType,
  parseStoredAlertPayload,
  renderAlertEmail,
  type AlertTemplateEvent,
  type AlertTemplateSubscription,
} from './templates.server'
import {
  buildUnsubscribeUrl,
  createAllUnsubscribeToken,
  createSubscriptionUnsubscribeToken,
  unsubscribeApp,
} from './unsubscribe.server'

export { encryptRecipient, decryptRecipient, hashRecipientAddress }
export { unsubscribeApp }
export type { AlertPayload, AlertType } from '#/lib/notifications'

export const MAX_DELIVERY_ATTEMPTS = 5
export const MAX_EVENTS_PER_RUN = 50
export const MAX_USERS_PER_RUN = 20
export const MAX_EVENTS_PER_EMAIL = 20
const DELIVERY_LEASE_MS = 10 * 60 * 1000
const RETRY_BASE_MS = 5 * 60 * 1000
const RETRY_MAX_MS = 6 * 60 * 60 * 1000
const STATE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const DIGEST_HOUR_LOCAL = 9

const PRICE_ALERT_TYPES = new Set<string>(['drop', 'rise', 'target', 'budget', 'added'])
const IMMEDIATE_PRICE_TYPES = "('drop', 'rise', 'target', 'budget', 'added')"

const PERMANENT_SUPPRESSION_CODES = new Set<string>(['E_RECIPIENT_SUPPRESSED'])

const NON_RETRYABLE_CODES = new Set<string>([
  'E_VALIDATION_ERROR',
  'E_TOO_MANY_RECIPIENTS',
  'E_TOO_MANY_ATTACHMENTS',
  'E_RECIPIENT_NOT_ALLOWED',
  'E_RECIPIENT_PLAN_RESTRICTED',
  'E_CONTENT_TOO_LARGE',
  'E_FIELD_MISSING',
  'E_HEADER_NOT_ALLOWED',
  'E_HEADER_USE_API_FIELD',
  'E_HEADER_VALUE_INVALID',
  'E_HEADER_VALUE_TOO_LONG',
  'E_HEADER_NAME_INVALID',
  'E_HEADERS_TOO_LARGE',
  'E_HEADERS_TOO_MANY',
])

export interface AlertChannelDecision {
  in_app: 0 | 1
  email_status: 'pending' | 'disabled'
}

/**
 * Shared channel decision helper for alert producers: in-app visibility follows
 * `in_app_enabled`; email is queued only for signed-in opted-in users with an
 * encrypted recipient and an email-enabled subscription.
 */
export function decideAlertChannels(input: {
  user?: {
    email_enabled?: number | null
    email?: string | null
    in_app_enabled?: number | null
  } | null
  subscription?: { email_enabled?: number | null } | null
}): AlertChannelDecision {
  const user = input.user
  const subscription = input.subscription
  const email = user?.email
  const inApp = Number(user?.in_app_enabled) === 1 ? 1 : 0
  const emailEligible =
    Boolean(user) &&
    Number(user?.email_enabled) === 1 &&
    typeof email === 'string' &&
    email.length > 0 &&
    Number(subscription?.email_enabled) === 1
  return {
    in_app: inApp,
    email_status: emailEligible ? 'pending' : 'disabled',
  }
}

interface AlertEmailConfig {
  email: SendEmail
  from: string | EmailAddress
  siteUrl: string
}

interface DueEventRow {
  id: string
  user_id: number
  subscription_id: string
  ad_id: number
  type: string
  payload: string
  created_at: number
  in_app: number
  attempts: number
  user_email: string | null
  user_locale: string | null
  user_email_enabled: number | null
  user_in_app_enabled: number | null
  user_immediate: number | null
  sub_id: string | null
  sub_kind: string | null
  sub_target: string | null
  sub_label: string | null
  sub_email_enabled: number | null
}

interface UserGroup {
  userId: number
  encryptedEmail: string
  immediate: boolean
  rows: DueEventRow[]
}

interface LocalParts {
  dateKey: string
  hour: number
  minute: number
  second: number
  year: number
  month: number
  day: number
}

interface SkopjeClock extends LocalParts {
  morningAt: number
  digestOpen: boolean
}

const skopjePartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Skopje',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function skopjeLocalParts(now: number): LocalParts {
  const parts = skopjePartsFormatter.formatToParts(new Date(now))
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  let hour = Number(read('hour'))
  if (hour === 24) hour = 0
  const year = Number(read('year')) || 1970
  const month = Number(read('month')) || 1
  const day = Number(read('day')) || 1
  return {
    dateKey: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    hour: Number.isFinite(hour) ? hour : 0,
    minute: Number(read('minute')) || 0,
    second: Number(read('second')) || 0,
    year,
    month,
    day,
  }
}

function timeZoneOffsetMs(instant: number): number {
  const parts = skopjeLocalParts(instant)
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return asUtc - Math.floor(instant / 1000) * 1000
}

/** Returns local date info plus today's 09:00 Europe/Skopje cutoff in epoch ms. */
function skopjeClock(now: number): SkopjeClock {
  const parts = skopjeLocalParts(now)
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, DIGEST_HOUR_LOCAL, 0, 0)
  let morningAt = wall - timeZoneOffsetMs(wall)
  // Refine once for DST transition days.
  morningAt = wall - timeZoneOffsetMs(morningAt)
  return {
    ...parts,
    morningAt,
    digestOpen: now >= morningAt,
  }
}

function hasUnsafeEmailChar(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return false
}

function isValidEmail(value: string): boolean {
  if (!value || value.length > 254) return false
  if (hasUnsafeEmailChar(value)) return false
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)
}

function parseFromAddress(raw: string | undefined): string | EmailAddress | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 320 || trimmed.includes('\r') || trimmed.includes('\n')) {
    return null
  }
  const angle = /^(.*)<([^<>]+)>$/.exec(trimmed)
  const name = angle?.[1]?.trim().replace(/^"|"$/g, '') ?? ''
  const address = (angle?.[2] ?? trimmed).trim()
  if (!isValidEmail(address)) return null
  if (!name) return address
  const cleanName = singleLine(name, 100)
  if (!cleanName) return address
  return { name: cleanName, email: address }
}

function parseSiteUrl(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:') return null
    if (!url.hostname || url.username || url.password) return null
    if (url.search || url.hash) return null
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')
    return `${url.origin}${path}`
  } catch {
    return null
  }
}

function parseEmailConfig(env: Env): AlertEmailConfig | null {
  const binding = (env as Partial<Pick<Env, 'EMAIL'>>).EMAIL
  if (!binding || typeof binding.send !== 'function') return null
  const from = parseFromAddress(env.ALERT_FROM)
  if (!from) return null
  const siteUrl = parseSiteUrl(env.ALERT_SITE_URL)
  if (!siteUrl) return null
  return {
    email: binding,
    from,
    siteUrl,
  }
}

function resolveLocale(raw: string | null | undefined): Locale {
  return raw === 'en' ? 'en' : 'mk'
}

function asChanges(result: D1Result<unknown> | undefined): number {
  const changes = result?.meta?.changes
  return typeof changes === 'number' && Number.isFinite(changes) ? changes : 0
}

function errorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null
  if (!('code' in error)) return null
  const value = (error as { code?: unknown }).code
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(trimmed) ? trimmed : null
}

function backoffMs(attempts: number): number {
  const exponent = Math.max(0, attempts - 1)
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** exponent)
}

async function disableEventRow(db: D1Database, id: string, now: number): Promise<void> {
  await db
    .prepare(
      "UPDATE alert_events SET email_status = 'disabled' WHERE id = ? AND (email_status = 'pending' OR email_status = 'sending') AND retry_at <= ?",
    )
    .bind(id, now)
    .run()
}

async function failEventRow(db: D1Database, id: string, now: number): Promise<void> {
  await db
    .prepare(
      "UPDATE alert_events SET email_status = 'failed' WHERE id = ? AND (email_status = 'pending' OR email_status = 'sending') AND retry_at <= ?",
    )
    .bind(id, now)
    .run()
}

async function releaseDigestClaim(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM alert_email_state WHERE key = ?').bind(key).run()
}

async function markClaimedSent(db: D1Database, ids: string[]): Promise<void> {
  await Promise.all(
    ids.map((id) =>
      db
        .prepare(
          "UPDATE alert_events SET email_status = 'sent' WHERE id = ? AND email_status = 'sending'",
        )
        .bind(id)
        .run(),
    ),
  )
}

async function markClaimedFailed(db: D1Database, ids: string[]): Promise<void> {
  await Promise.all(
    ids.map((id) =>
      db
        .prepare(
          "UPDATE alert_events SET email_status = 'failed' WHERE id = ? AND email_status = 'sending'",
        )
        .bind(id)
        .run(),
    ),
  )
}

async function subscribeLinks(input: {
  env: Env
  siteUrl: string
  userId: number
  locale: Locale
  subscriptionIds: string[]
  now: number
}): Promise<{
  all: string
  manage: string
  bySubscription: Record<string, string>
}> {
  const bySubscription: Record<string, string> = {}
  for (const subscriptionId of input.subscriptionIds) {
    const token = await createSubscriptionUnsubscribeToken(
      input.env,
      input.userId,
      subscriptionId,
      input.now,
    )
    bySubscription[subscriptionId] = buildUnsubscribeUrl(input.siteUrl, token)
  }
  const allToken = await createAllUnsubscribeToken(input.env, input.userId, input.now)
  return {
    all: buildUnsubscribeUrl(input.siteUrl, allToken),
    manage: `${input.siteUrl}/${input.locale}/account?tab=notifications`,
    bySubscription,
  }
}

async function deliverUserRows(input: {
  env: Env
  db: D1Database
  config: AlertEmailConfig
  now: number
  group: UserGroup
  email: string
  encryptedEmail: string
  addressHash: string
  rows: DueEventRow[]
  kind: 'digest' | 'immediate'
}): Promise<void> {
  const { env, db, config, now, group, email, encryptedEmail, addressHash, rows, kind } = input
  if (rows.length === 0) return

  let digestKey: string | null = null
  if (kind === 'digest') {
    const clock = skopjeClock(now)
    if (!clock.digestOpen) return
    digestKey = `digest:${group.userId}:${clock.dateKey}`
    const claim = await db
      .prepare('INSERT OR IGNORE INTO alert_email_state (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(digestKey, clock.dateKey, now)
      .run()
    if (asChanges(claim) < 1) return
  }

  const claimed: Array<{ row: DueEventRow; attempts: number }> = []
  const leaseUntil = now + DELIVERY_LEASE_MS
  for (const row of rows) {
    if (claimed.length >= MAX_EVENTS_PER_EMAIL) break
    const update = await db
      .prepare(
        `UPDATE alert_events
         SET email_status = 'sending', attempts = attempts + 1, retry_at = ?
         WHERE id = ?
           AND (email_status = 'pending' OR email_status = 'sending')
           AND retry_at <= ?
           AND attempts < ?
           AND EXISTS (
             SELECT 1 FROM alert_users u
             WHERE u.user_id = alert_events.user_id
               AND u.email_enabled = 1
               AND u.email = ?
           )
           AND EXISTS (
             SELECT 1 FROM alert_subscriptions s
             WHERE s.id = alert_events.subscription_id
               AND s.user_id = alert_events.user_id
               AND s.email_enabled = 1
           )
           AND NOT EXISTS (
             SELECT 1 FROM alert_email_suppressions sup
             WHERE sup.address_hash = ?
           )`,
      )
      .bind(leaseUntil, row.id, now, MAX_DELIVERY_ATTEMPTS, encryptedEmail, addressHash)
      .run()
    if (asChanges(update) === 1) {
      claimed.push({ row, attempts: Number(row.attempts) + 1 })
    }
  }

  if (claimed.length === 0) {
    if (digestKey) await releaseDigestClaim(db, digestKey)
    return
  }

  const claimedIds = claimed.map((item) => item.row.id)
  const locale = resolveLocale(claimed[0]?.row.user_locale)
  const subscriptions: Record<string, AlertTemplateSubscription> = {}
  const templateEvents: AlertTemplateEvent[] = []
  for (const { row } of claimed) {
    if (!subscriptions[row.subscription_id]) {
      subscriptions[row.subscription_id] = {
        id: row.subscription_id,
        kind: row.sub_kind === 'search' ? 'search' : 'ad',
        target: row.sub_target ?? '',
        label: row.sub_label ?? '',
      }
    }
    templateEvents.push({
      id: row.id,
      adId: Number(row.ad_id),
      type: normalizeAlertType(row.type),
      payload: parseStoredAlertPayload(row.payload),
      createdAt: Number(row.created_at),
      subscriptionId: row.subscription_id,
    })
  }

  const links = await subscribeLinks({
    env,
    siteUrl: config.siteUrl,
    userId: group.userId,
    locale,
    subscriptionIds: Object.keys(subscriptions),
    now,
  })
  const rendered = renderAlertEmail({
    locale,
    kind,
    siteUrl: config.siteUrl,
    events: templateEvents,
    subscriptions,
    links,
  })

  const headers: Record<string, string> = {
    'Content-Language': locale === 'mk' ? 'mk' : 'en',
    'List-Unsubscribe': `<${links.all}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }

  let sendError: unknown = null
  try {
    await config.email.send({
      from: config.from,
      to: email,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      headers,
    })
  } catch (error) {
    sendError = error
  }

  if (sendError === null) {
    // The provider accepted the message. If D1 finalization fails, leave the
    // events in 'sending' until the lease expires rather than retrying now.
    try {
      await markClaimedSent(db, claimedIds)
    } catch {
      console.error(
        JSON.stringify({
          message: 'alert email accepted but finalization failed',
          userId: group.userId,
          kind,
          eventCount: claimed.length,
        }),
      )
    }
    return
  }

  const code = errorCode(sendError)
  const permanentlySuppressed = code !== null && PERMANENT_SUPPRESSION_CODES.has(code)
  const retryable =
    !(sendError instanceof TypeError) &&
    !permanentlySuppressed &&
    !NON_RETRYABLE_CODES.has(code ?? '')
  const logBase = {
    message: 'alert email send failed',
    code,
    userId: group.userId,
    kind,
    eventCount: claimed.length,
    retryable,
  }

  if (permanentlySuppressed) {
    try {
      const suppressionReason = code ?? 'E_RECIPIENT_SUPPRESSED'
      await db
        .prepare(
          'INSERT OR IGNORE INTO alert_email_suppressions (address_hash, reason, created_at) VALUES (?, ?, ?)',
        )
        .bind(addressHash, suppressionReason, now)
        .run()
      await db
        .prepare('UPDATE alert_users SET email_enabled = 0, updated_at = ? WHERE user_id = ?')
        .bind(now, group.userId)
        .run()
      await markClaimedFailed(db, claimedIds)
    } catch {
      console.error(
        JSON.stringify({
          message: 'alert email suppression update failed',
          userId: group.userId,
          kind,
          eventCount: claimed.length,
        }),
      )
    }
    console.error(JSON.stringify(logBase))
    return
  }

  if (!retryable) {
    await markClaimedFailed(db, claimedIds)
    console.error(JSON.stringify(logBase))
    return
  }

  for (const item of claimed) {
    if (item.attempts >= MAX_DELIVERY_ATTEMPTS) {
      await db
        .prepare(
          "UPDATE alert_events SET email_status = 'failed' WHERE id = ? AND email_status = 'sending'",
        )
        .bind(item.row.id)
        .run()
    } else {
      const retryAt = now + backoffMs(item.attempts)
      await db
        .prepare(
          "UPDATE alert_events SET email_status = 'pending', retry_at = ? WHERE id = ? AND email_status = 'sending'",
        )
        .bind(retryAt, item.row.id)
        .run()
    }
  }
  if (digestKey) await releaseDigestClaim(db, digestKey)
  console.error(JSON.stringify(logBase))
}

export async function deliverAlerts(env: Env, now: number): Promise<void> {
  try {
    const db = env.DB
    if (!db) return
    const config = parseEmailConfig(env)
    if (!config) return

    try {
      await db
        .prepare('DELETE FROM alert_email_state WHERE updated_at < ?')
        .bind(now - STATE_RETENTION_MS)
        .run()
    } catch {
      // Opportunistic state cleanup must never block delivery.
    }

    const clock = skopjeClock(now)
    try {
      await db
        .prepare(
          `UPDATE alert_events
           SET email_status = 'disabled'
           WHERE email_status = 'pending'
             AND (
               NOT EXISTS (
                 SELECT 1 FROM alert_users u
                 WHERE u.user_id = alert_events.user_id
                   AND u.email_enabled = 1
                   AND u.email IS NOT NULL
                   AND u.email <> ''
               )
               OR NOT EXISTS (
                 SELECT 1 FROM alert_subscriptions s
                 WHERE s.id = alert_events.subscription_id
                   AND s.email_enabled = 1
               )
             )`,
        )
        .run()
    } catch {
      // Best-effort cleanup of pending events for disabled opt-ins.
    }

    const due = await db
      .prepare(
        `SELECT e.id, e.user_id, e.subscription_id, e.ad_id, e.type, e.payload, e.created_at,
                e.in_app, e.attempts,
                u.email AS user_email, u.locale AS user_locale,
                u.email_enabled AS user_email_enabled,
                u.in_app_enabled AS user_in_app_enabled,
                u.immediate AS user_immediate,
                s.id AS sub_id, s.kind AS sub_kind, s.target AS sub_target,
                s.label AS sub_label, s.email_enabled AS sub_email_enabled
         FROM alert_events e
         LEFT JOIN alert_users u ON u.user_id = e.user_id
         LEFT JOIN alert_subscriptions s ON s.id = e.subscription_id
         WHERE (e.email_status = 'pending' OR e.email_status = 'sending')
           AND e.retry_at <= ?
           AND e.attempts < ?
           AND (
             (u.immediate = 1 AND e.type IN ${IMMEDIATE_PRICE_TYPES})
             OR (
               ? = 1
               AND e.created_at <= ?
               AND NOT EXISTS (
                 SELECT 1 FROM alert_email_state st
                 WHERE st.key = ? || e.user_id || ?
               )
             )
           )
         ORDER BY e.created_at ASC, e.id ASC
         LIMIT ?`,
      )
      .bind(
        now,
        MAX_DELIVERY_ATTEMPTS,
        clock.digestOpen ? 1 : 0,
        clock.morningAt,
        'digest:',
        `:${clock.dateKey}`,
        MAX_EVENTS_PER_RUN,
      )
      .all<DueEventRow>()

    const rows = due.results ?? []
    if (rows.length === 0) return

    const groups = new Map<number, UserGroup>()
    for (const row of rows) {
      if (Number(row.user_email_enabled) !== 1 || !row.user_email) {
        await disableEventRow(db, row.id, now)
        continue
      }
      if (!row.sub_id || Number(row.sub_email_enabled) !== 1) {
        await disableEventRow(db, row.id, now)
        continue
      }
      let group = groups.get(row.user_id)
      if (!group) {
        if (groups.size >= MAX_USERS_PER_RUN) continue
        group = {
          userId: row.user_id,
          encryptedEmail: row.user_email,
          immediate: Number(row.user_immediate) === 1,
          rows: [],
        }
        groups.set(row.user_id, group)
      }
      group.rows.push(row)
    }

    for (const group of groups.values()) {
      try {
        const email = await decryptRecipient(env, group.encryptedEmail)
        if (!email || !isValidEmail(email)) {
          for (const row of group.rows) await failEventRow(db, row.id, now)
          console.error(
            JSON.stringify({
              message: 'alert recipient unavailable',
              userId: group.userId,
              eventCount: group.rows.length,
            }),
          )
          continue
        }

        const addressHash = await hashRecipientAddress(email)
        const suppressed = await db
          .prepare('SELECT address_hash FROM alert_email_suppressions WHERE address_hash = ?')
          .bind(addressHash)
          .first<{ address_hash: string }>()
        if (suppressed) {
          await db
            .prepare('UPDATE alert_users SET email_enabled = 0, updated_at = ? WHERE user_id = ?')
            .bind(now, group.userId)
            .run()
          await db
            .prepare(
              "UPDATE alert_events SET email_status = 'disabled' WHERE user_id = ? AND email_status = 'pending'",
            )
            .bind(group.userId)
            .run()
          for (const row of group.rows) await disableEventRow(db, row.id, now)
          continue
        }

        const immediateRows: DueEventRow[] = []
        const dailyRows: DueEventRow[] = []
        for (const row of group.rows) {
          if (group.immediate && PRICE_ALERT_TYPES.has(row.type)) immediateRows.push(row)
          else dailyRows.push(row)
        }

        if (immediateRows.length > 0) {
          await deliverUserRows({
            env,
            db,
            config,
            now,
            group,
            email,
            encryptedEmail: group.encryptedEmail,
            addressHash,
            rows: immediateRows,
            kind: 'immediate',
          })
        }
        if (dailyRows.length > 0) {
          await deliverUserRows({
            env,
            db,
            config,
            now,
            group,
            email,
            encryptedEmail: group.encryptedEmail,
            addressHash,
            rows: dailyRows,
            kind: 'digest',
          })
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            message: 'alert delivery user group failed',
            userId: group.userId,
            code: errorCode(error),
          }),
        )
      }
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'alert delivery failed',
        code: errorCode(error),
      }),
    )
  }
}
