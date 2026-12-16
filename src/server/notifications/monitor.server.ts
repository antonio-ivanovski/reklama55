import type { AdDetail, AdSummary, SearchParams, SearchResult } from '#/lib/domain'
import type { AlertPayload, AlertType } from '#/lib/notifications'
import { getAdById } from '#/server/services/ads.server'
import { searchAds } from '#/server/services/search.server'

import {
  buildAlertDedupeKey,
  detectAdChange,
  detectBudgetCrossing,
  detectNewListing,
  fixedAmount,
  isAboveSearchBudget,
  isFreshListing,
  isLikelyRepost,
  normalizeAlertCurrency,
  observedAdStateFromAd,
  parseAlertAdTarget,
  parseAlertSearchTarget,
  sanitizeAlertContext,
  type ObservedAdState,
  type ParsedAlertSearchTarget,
  type RepostFingerprint,
  type StoredObservation,
} from './detect.server'
import { decideAlertChannels } from './email.server'

export const AD_POLL_INTERVAL_MS = 30 * 60 * 1000
export const SEARCH_POLL_INTERVAL_MS = 15 * 60 * 1000
/** Hard cap on all service requests (ad lookups, searches and companion searches) per run. */
export const MAX_REQUESTS_PER_RUN = 20
/** Hard cap on D1 statement executions per run, including lease, cleanup and release. */
export const MAX_D1_CALLS_PER_RUN = 450
export const MAX_MONITOR_D1_CALLS = MAX_D1_CALLS_PER_RUN
export const MAX_DUE_SUBSCRIPTIONS = 200
export const MAX_SEARCH_ITEMS_PER_POLL = 45
export const MONITOR_LEASE_MS = 5 * 60 * 1000
export const RETRY_BASE_MS = 5 * 60 * 1000
export const RETRY_MAX_MS = 6 * 60 * 60 * 1000
export const MAX_MISSES = 20
export const OBSERVATION_RETENTION_MS = 90 * 24 * 60 * 60 * 1000
export const EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000
export const STALE_ACCOUNT_MS = 180 * 24 * 60 * 60 * 1000
export const IN_APP_DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000
export const MAX_CLEANUP_EVENTS = 200
export const MAX_CLEANUP_OBSERVATIONS = 500
export const MAX_STALE_ACCOUNTS = 20
/** Reserved for bounded cleanup (3 statements) plus lease release (1). */
const D1_POST_PROCESS_RESERVE = 4
const OBSERVATION_QUERY_CHUNK = 80
const DB_BATCH_STATEMENTS = 80
const MIN_GROUP_D1_CALLS = 3
const REPOST_QUERY_CHUNK = 20

export interface AlertMonitorDeps {
  getAdById: (id: number) => Promise<AdDetail | null>
  searchAds: (params: SearchParams) => Promise<SearchResult>
}

interface DueSubscriptionRow {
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
  user_email: string | null
  user_email_enabled: number | null
  user_in_app_enabled: number | null
  user_immediate: number | null
}

interface DueGroup {
  key: string
  kind: 'ad' | 'search'
  adId: number | null
  search: ParsedAlertSearchTarget | null
  members: DueSubscriptionRow[]
  earliest: number
  ownerKey: string
}

interface UserQueue {
  ownerKey: string
  groups: DueGroup[]
}

interface MonitorLease {
  acquired: boolean
  token: string | null
  leaseUntil: number | null
}

interface PendingAlert {
  subscription: DueSubscriptionRow
  adId: number
  type: AlertType
  payload: AlertPayload
  previousSeenAt: number | null
}

interface GroupResult {
  requestsUsed: number
  budgetBlocked: boolean
}

type SqlBinding = string | number | null

interface SqlStatement {
  sql: string
  bindings: SqlBinding[]
}

interface SearchEntry {
  ad: AdSummary
  state: ObservedAdState
  promoted: boolean
}

const OBSERVATION_COLUMNS =
  'ad_id, price_kind, price_amount, price_currency, title_fp, image_fp, location_fp, published_at, first_seen_at, last_seen_at'

class D1BudgetExhausted extends Error {
  constructor() {
    super('alert monitor D1 budget exhausted')
    this.name = 'D1BudgetExhausted'
  }
}

function isD1BudgetExhausted(error: unknown): boolean {
  return error instanceof D1BudgetExhausted
}

class MonitorD1 {
  readonly db: D1Database
  readonly limit: number
  used = 0

  constructor(db: D1Database, limit = MAX_D1_CALLS_PER_RUN) {
    this.db = db
    this.limit = limit
  }

  get remaining(): number {
    return this.limit - this.used
  }

  /** Budget available to monitoring work after reserving cleanup and lease release. */
  get processingRemaining(): number {
    return Math.max(0, this.remaining - D1_POST_PROCESS_RESERVE)
  }

  private spend(statements: number): void {
    if (statements <= 0) return
    if (this.used + statements > this.limit) throw new D1BudgetExhausted()
    this.used += statements
  }

  async run(sql: string, ...bindings: SqlBinding[]): Promise<D1Result> {
    this.spend(1)
    return this.db
      .prepare(sql)
      .bind(...bindings)
      .run()
  }

  async first<T>(sql: string, ...bindings: SqlBinding[]): Promise<T | null> {
    this.spend(1)
    return this.db
      .prepare(sql)
      .bind(...bindings)
      .first<T>()
  }

  async all<T>(sql: string, ...bindings: SqlBinding[]): Promise<T[]> {
    this.spend(1)
    const result = await this.db
      .prepare(sql)
      .bind(...bindings)
      .all<T>()
    return result.results ?? []
  }

  async batch(statements: SqlStatement[]): Promise<void> {
    if (statements.length === 0) return
    // Each statement counts against the budget even when sent in one batch.
    this.spend(statements.length)
    const prepared = statements.map((statement) =>
      this.db.prepare(statement.sql).bind(...statement.bindings),
    )
    if (typeof this.db.batch === 'function') {
      for (let offset = 0; offset < prepared.length; offset += DB_BATCH_STATEMENTS) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- bounded batch chunks must stay sequential for budget and ordering
        await this.db.batch(prepared.slice(offset, offset + DB_BATCH_STATEMENTS))
      }
      return
    }
    for (const statement of prepared) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- fallback for test doubles without batch must preserve statement order
      await statement.run()
    }
  }
}

const MAX_ERROR_CLASSIFICATION_CHARS = 80

/** Safe error classification for logs: only error name and optional string code, never messages. */
export function safeErrorFields(error: unknown): { errorName: string; errorCode?: string } {
  if (error instanceof Error) {
    const errorName = (error.name || 'Error').slice(0, MAX_ERROR_CLASSIFICATION_CHARS)
    if ('code' in error && typeof error.code === 'string') {
      return { errorName, errorCode: error.code.slice(0, MAX_ERROR_CLASSIFICATION_CHARS) }
    }
    return { errorName }
  }
  return { errorName: 'UnknownError' }
}

/** Structured log for a scheduled monitor run that failed outside the monitor's own logging. */
export function formatMonitorFailureLog(scheduledTime: number, error: unknown): string {
  return JSON.stringify({
    message: 'Alert monitoring failed',
    scheduledTime,
    ...safeErrorFields(error),
  })
}

/** Structured logs include only safe error classification; raw upstream messages are never logged. */
function logMonitorError(scope: string, error: unknown): void {
  console.error(
    JSON.stringify({
      message: 'alert monitor error',
      scope,
      ...safeErrorFields(error),
    }),
  )
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function retryDelayMs(misses: number): number {
  const multiplier = 2 ** Math.max(0, Math.min(misses, 10) - 1)
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * multiplier)
}

function resultChanges(result: D1Result): number | undefined {
  const value: unknown = result
  if (typeof value !== 'object' || value === null || !('meta' in value)) return undefined
  const meta = value.meta
  if (typeof meta !== 'object' || meta === null || !('changes' in meta)) return undefined
  return typeof meta.changes === 'number' ? meta.changes : undefined
}

async function acquireMonitorLease(executor: MonitorD1, now: number): Promise<MonitorLease> {
  const token = crypto.randomUUID()
  const leaseUntil = now + MONITOR_LEASE_MS
  try {
    const result = await executor.run(
      `INSERT INTO alert_monitor_state (id, lease_until, lease_owner, last_run_at, updated_at)
       VALUES (1, ?1, ?2, ?3, ?3)
       ON CONFLICT(id) DO UPDATE SET
         lease_until = excluded.lease_until,
         lease_owner = excluded.lease_owner,
         last_run_at = excluded.last_run_at,
         updated_at = excluded.updated_at
       WHERE alert_monitor_state.lease_until <= ?3`,
      leaseUntil,
      token,
      now,
    )
    const changes = resultChanges(result)
    if (typeof changes === 'number') {
      return changes > 0
        ? { acquired: true, token, leaseUntil }
        : { acquired: false, token: null, leaseUntil: null }
    }
    const row = await executor.first<{ lease_owner: string | null }>(
      'SELECT lease_owner FROM alert_monitor_state WHERE id = 1',
    )
    return row?.lease_owner === token
      ? { acquired: true, token, leaseUntil }
      : { acquired: false, token: null, leaseUntil: null }
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('acquire lease', error)
    // Fail closed: without a verified lease, skip the run instead of risking overlap.
    return { acquired: false, token: null, leaseUntil: null }
  }
}

async function releaseMonitorLease(
  executor: MonitorD1,
  lease: MonitorLease,
  now: number,
): Promise<void> {
  if (!lease.token) return
  try {
    await executor.run(
      'UPDATE alert_monitor_state SET lease_until = 0, lease_owner = NULL, updated_at = ?1 WHERE id = 1 AND lease_owner = ?2',
      now,
      lease.token,
    )
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('release lease', error)
  }
}

async function loadDueSubscriptions(
  executor: MonitorD1,
  now: number,
): Promise<DueSubscriptionRow[]> {
  return executor.all<DueSubscriptionRow>(
    `SELECT
       s.id, s.user_id, s.kind, s.target, s.label, s.mode, s.threshold, s.currency,
       s.email_enabled, s.created_at, s.next_check, s.initialized, s.misses,
       u.email AS user_email, u.email_enabled AS user_email_enabled,
       u.in_app_enabled AS user_in_app_enabled, u.immediate AS user_immediate
     FROM alert_subscriptions s
     LEFT JOIN alert_users u ON u.user_id = s.user_id
     WHERE s.next_check <= ?1
     ORDER BY s.next_check ASC, s.id ASC
     LIMIT ?2`,
    now,
    MAX_DUE_SUBSCRIPTIONS,
  )
}

function failureStatement(subscription: DueSubscriptionRow, now: number): SqlStatement {
  const currentMisses = Number.isFinite(subscription.misses) ? Math.trunc(subscription.misses) : 0
  const misses = Math.min(MAX_MISSES, Math.max(0, currentMisses) + 1)
  return {
    sql: 'UPDATE alert_subscriptions SET misses = ?1, next_check = ?2 WHERE id = ?3',
    bindings: [misses, now + retryDelayMs(misses), subscription.id],
  }
}

async function scheduleFailures(
  executor: MonitorD1,
  subscriptions: DueSubscriptionRow[],
  now: number,
): Promise<boolean> {
  if (subscriptions.length === 0) return true
  const max = Math.min(subscriptions.length, executor.processingRemaining)
  if (max <= 0) return false
  try {
    await executor.batch(
      subscriptions.slice(0, max).map((subscription) => failureStatement(subscription, now)),
    )
  } catch (error) {
    if (isD1BudgetExhausted(error)) throw error
    logMonitorError('schedule failures', error)
    return false
  }
  return max === subscriptions.length
}

function observationStatement(
  subscriptionId: string,
  state: ObservedAdState,
  now: number,
): SqlStatement {
  return {
    sql: `INSERT INTO alert_observations (
       subscription_id, ad_id, price_kind, price_amount, price_currency,
       title_fp, image_fp, location_fp, published_at, first_seen_at, last_seen_at
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
     ON CONFLICT(subscription_id, ad_id) DO UPDATE SET
       price_kind = excluded.price_kind,
       price_amount = excluded.price_amount,
       price_currency = excluded.price_currency,
       title_fp = excluded.title_fp,
       image_fp = excluded.image_fp,
       location_fp = excluded.location_fp,
       published_at = excluded.published_at,
       last_seen_at = excluded.last_seen_at`,
    bindings: [
      subscriptionId,
      state.adId,
      state.price.kind,
      state.price.amount,
      state.price.currency,
      state.titleFp,
      state.imageFp,
      state.locationFp,
      state.publishedAt,
      now,
      now,
    ],
  }
}

function successStatement(subscriptionId: string, nextCheck: number): SqlStatement {
  return {
    sql: 'UPDATE alert_subscriptions SET initialized = 1, misses = 0, next_check = ?1 WHERE id = ?2',
    bindings: [nextCheck, subscriptionId],
  }
}

function eventStatement(alert: PendingAlert, now: number): SqlStatement {
  const { subscription, adId, type } = alert
  const payload: AlertPayload = {
    title: alert.payload.title.trim()
      ? alert.payload.title.trim().slice(0, 240)
      : subscription.label.trim().slice(0, 240),
    imageUrl: alert.payload.imageUrl,
    amount: asNumber(alert.payload.amount),
    previous: asNumber(alert.payload.previous),
    currency:
      normalizeAlertCurrency(alert.payload.currency) ||
      normalizeAlertCurrency(subscription.currency) ||
      'UNKNOWN',
    ...sanitizeAlertContext({
      city: alert.payload.city,
      category: alert.payload.category,
      specs: alert.payload.specs,
    }),
  }
  const payloadJson = JSON.stringify(payload)
  const channels = decideAlertChannels({
    user: {
      email_enabled: subscription.user_email_enabled,
      email: subscription.user_email,
      in_app_enabled: subscription.user_in_app_enabled,
    },
    subscription: { email_enabled: subscription.email_enabled },
  })
  const emailStatus = channels.email_status
  const inApp = channels.in_app
  const dedupeKey = buildAlertDedupeKey({
    subscriptionId: subscription.id,
    adId,
    type,
    previous: payload.previous,
    amount: payload.amount,
    currency: payload.currency,
    previousSeenAt: alert.previousSeenAt,
  })
  return {
    sql: `INSERT OR IGNORE INTO alert_events (
       id, user_id, subscription_id, ad_id, type, payload, created_at, read_at,
       in_app, email_status, attempts, retry_at, dedupe_key
     )
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL,
       CASE
         WHEN ?8 = 1 AND EXISTS (
           SELECT 1 FROM alert_events existing
           WHERE existing.user_id = ?2
             AND existing.subscription_id <> ?3
             AND existing.ad_id = ?4
             AND existing.type = ?5
             AND existing.in_app = 1
             AND existing.payload = ?6
             AND existing.created_at >= ?11
         ) THEN 0
         ELSE ?8
       END,
       ?9, 0, 0, ?10`,
    bindings: [
      crypto.randomUUID(),
      subscription.user_id,
      subscription.id,
      adId,
      type,
      payloadJson,
      now,
      inApp,
      emailStatus,
      dedupeKey,
      now - IN_APP_DUPLICATE_WINDOW_MS,
    ],
  }
}

function pendingAlert(
  subscription: DueSubscriptionRow,
  adId: number,
  detected: {
    type: AlertType
    payload: AlertPayload
    previousSeenAt: number | null
  },
): PendingAlert {
  return {
    subscription,
    adId,
    type: detected.type,
    payload: detected.payload,
    previousSeenAt: detected.previousSeenAt,
  }
}

function boundedSearchItems(result: SearchResult | null | undefined): AdSummary[] {
  const items = Array.isArray(result?.items)
    ? result.items
    : Array.isArray(result?.organic)
      ? result.organic
      : []
  const out: AdSummary[] = []
  const seen = new Set<number>()
  for (const item of items) {
    if (out.length >= MAX_SEARCH_ITEMS_PER_POLL) break
    if (!item || !Number.isInteger(item.id) || item.id <= 0 || seen.has(item.id)) continue
    seen.add(item.id)
    out.push(item)
  }
  return out
}

async function loadAdObservations(
  executor: MonitorD1,
  adId: number,
  members: DueSubscriptionRow[],
): Promise<Map<string, StoredObservation>> {
  const placeholders = members.map((_, index) => `?${index + 2}`).join(', ')
  const rows = await executor.all<StoredObservation & { subscription_id: string }>(
    `SELECT subscription_id, ${OBSERVATION_COLUMNS}
     FROM alert_observations
     WHERE ad_id = ?1 AND subscription_id IN (${placeholders})`,
    adId,
    ...members.map((member) => member.id),
  )
  const bySubscription = new Map<string, StoredObservation>()
  for (const row of rows) bySubscription.set(row.subscription_id, row)
  return bySubscription
}

async function loadSearchObservations(
  executor: MonitorD1,
  subscriptionId: string,
  ids: number[],
): Promise<Map<number, StoredObservation>> {
  const observations = new Map<number, StoredObservation>()
  if (ids.length === 0) return observations
  const placeholders = ids.map((_, index) => `?${index + 2}`).join(', ')
  const rows = await executor.all<StoredObservation>(
    `SELECT ${OBSERVATION_COLUMNS}
     FROM alert_observations
     WHERE subscription_id = ?1 AND ad_id IN (${placeholders})`,
    subscriptionId,
    ...ids,
  )
  for (const row of rows) observations.set(row.ad_id, row)
  return observations
}

async function loadRepostMatches(
  executor: MonitorD1,
  subscriptionId: string,
  candidates: ObservedAdState[],
): Promise<RepostFingerprint[]> {
  const matches: RepostFingerprint[] = []
  for (let offset = 0; offset < candidates.length; offset += REPOST_QUERY_CHUNK) {
    const chunk = candidates.slice(offset, offset + REPOST_QUERY_CHUNK)
    const imageFps = [
      ...new Set(
        chunk
          .map((candidate) => candidate.imageFp)
          .filter((value): value is string => value != null),
      ),
    ]
    const titleFps = [
      ...new Set(
        chunk
          .map((candidate) => candidate.titleFp)
          .filter((value): value is string => value != null),
      ),
    ]
    const locationFps = [
      ...new Set(
        chunk
          .map((candidate) => candidate.locationFp)
          .filter((value): value is string => value != null),
      ),
    ]
    const bindings: SqlBinding[] = [subscriptionId]
    const clauses: string[] = []
    if (imageFps.length > 0) {
      const placeholders = imageFps
        .map((value) => {
          bindings.push(value)
          return `?${bindings.length}`
        })
        .join(', ')
      clauses.push(`(image_fp IS NOT NULL AND image_fp IN (${placeholders}))`)
    }
    if (titleFps.length > 0 && locationFps.length > 0) {
      const titlePlaceholders = titleFps
        .map((value) => {
          bindings.push(value)
          return `?${bindings.length}`
        })
        .join(', ')
      const locationPlaceholders = locationFps
        .map((value) => {
          bindings.push(value)
          return `?${bindings.length}`
        })
        .join(', ')
      clauses.push(
        `(image_fp IS NULL AND title_fp IN (${titlePlaceholders}) AND location_fp IN (${locationPlaceholders}))`,
      )
    }
    if (clauses.length === 0) continue
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded fingerprint chunks are sequential to respect the D1 call budget
    const rows = await executor.all<{
      ad_id: number
      image_fp: string | null
      title_fp: string | null
      location_fp: string | null
    }>(
      `SELECT ad_id, image_fp, title_fp, location_fp
       FROM alert_observations
       WHERE subscription_id = ?1 AND (${clauses.join(' OR ')})`,
      ...bindings,
    )
    for (const row of rows) {
      matches.push({
        adId: row.ad_id,
        imageFp: row.image_fp,
        titleFp: row.title_fp,
        locationFp: row.location_fp,
      })
    }
  }
  return matches
}

async function processAdGroup(
  executor: MonitorD1,
  group: DueGroup,
  now: number,
  remainingRequests: number,
  deps: AlertMonitorDeps,
): Promise<GroupResult> {
  if (remainingRequests <= 0 || group.adId == null) return { requestsUsed: 0, budgetBlocked: false }
  let detail: AdDetail | null
  try {
    detail = await deps.getAdById(group.adId)
  } catch (error) {
    logMonitorError('poll ad', error)
    const allScheduled = await scheduleFailures(executor, group.members, now)
    return { requestsUsed: 1, budgetBlocked: !allScheduled }
  }
  if (!detail) {
    const allScheduled = await scheduleFailures(executor, group.members, now)
    return { requestsUsed: 1, budgetBlocked: !allScheduled }
  }
  const current = observedAdStateFromAd(detail)
  let offset = 0
  let budgetBlocked = false
  while (offset < group.members.length) {
    // One existing-observation query plus two statements per member (upsert + success).
    const memberCapacity = Math.floor((executor.processingRemaining - 1) / 2)
    if (memberCapacity <= 0) {
      budgetBlocked = true
      break
    }
    const chunkSize = Math.min(
      OBSERVATION_QUERY_CHUNK,
      memberCapacity,
      group.members.length - offset,
    )
    const chunk = group.members.slice(offset, offset + chunkSize)
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded chunks are sequential to respect the D1 call budget and fair progress
    const existing = await loadAdObservations(executor, group.adId, chunk)
    const entries = chunk.map((subscription) => {
      const previous = existing.get(subscription.id) ?? null
      const initialized = subscription.initialized === 1
      let alert: PendingAlert | null = null
      if (initialized && previous) {
        const detected = detectAdChange({
          previous,
          current,
          mode: subscription.mode,
          threshold: subscription.threshold,
          currency: subscription.currency,
        })
        if (detected) alert = pendingAlert(subscription, current.adId, detected)
      }
      return { subscription, alert }
    })
    let count = 0
    let cost = 0
    for (const entry of entries) {
      const entryCost = 2 + (entry.alert ? 1 : 0)
      if (cost + entryCost > executor.processingRemaining) break
      cost += entryCost
      count += 1
    }
    if (count === 0) {
      budgetBlocked = true
      break
    }
    const selected = entries.slice(0, count)
    const statements: SqlStatement[] = []
    for (const entry of selected) {
      if (entry.alert) statements.push(eventStatement(entry.alert, now))
      statements.push(observationStatement(entry.subscription.id, current, now))
      statements.push(successStatement(entry.subscription.id, now + AD_POLL_INTERVAL_MS))
    }
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each chunk stays within the remaining D1 budget
      await executor.batch(statements)
    } catch (error) {
      if (isD1BudgetExhausted(error)) throw error
      logMonitorError('write ad observations', error)
      break
    }
    offset += count
    if (count < chunk.length) {
      budgetBlocked = true
      break
    }
  }
  if (offset < group.members.length) budgetBlocked = true
  return { requestsUsed: 1, budgetBlocked }
}

async function processSearchMember(
  executor: MonitorD1,
  subscription: DueSubscriptionRow,
  target: ParsedAlertSearchTarget,
  mainEntries: SearchEntry[],
  companionStates: ObservedAdState[],
  now: number,
): Promise<boolean> {
  const initialized = subscription.initialized === 1
  const mainIds = mainEntries.map((entry) => entry.ad.id)
  const applicableCompanionStates = companionStates.filter((state) =>
    isAboveSearchBudget({
      price: state.price,
      budget: target.budget,
      criterionCurrency: subscription.currency,
    }),
  )
  const obsCount = mainEntries.length + applicableCompanionStates.length
  const readExistingCost = mainIds.length > 0 ? 1 : 0
  if (executor.processingRemaining < readExistingCost + obsCount + 1) return false
  const existing =
    mainIds.length > 0
      ? await loadSearchObservations(executor, subscription.id, mainIds)
      : new Map<number, StoredObservation>()

  const alerts: PendingAlert[] = []
  const freshCandidates: ObservedAdState[] = []
  if (initialized) {
    for (const entry of mainEntries) {
      const previous = existing.get(entry.ad.id) ?? null
      if (previous) {
        if (!entry.promoted && target.budget != null) {
          const detected = detectBudgetCrossing({
            previous,
            current: entry.state,
            budget: target.budget,
            currency: subscription.currency,
          })
          if (detected) alerts.push(pendingAlert(subscription, entry.state.adId, detected))
        }
      } else if (
        !entry.promoted &&
        isFreshListing(entry.ad.publishedAt, now, subscription.created_at)
      ) {
        freshCandidates.push(entry.state)
      }
    }
    if (freshCandidates.length > 0) {
      const repostQueries = Math.ceil(freshCandidates.length / REPOST_QUERY_CHUNK)
      // Fingerprint lookup + worst-case one new event per candidate must still fit.
      if (executor.processingRemaining < repostQueries + obsCount + 1 + freshCandidates.length) {
        return false
      }
      const known = await loadRepostMatches(executor, subscription.id, freshCandidates)
      for (const row of existing.values()) {
        known.push({
          adId: row.ad_id,
          imageFp: row.image_fp,
          titleFp: row.title_fp,
          locationFp: row.location_fp,
        })
      }
      for (const candidate of freshCandidates) {
        const repost = known.some((fingerprint) => isLikelyRepost(candidate, fingerprint))
        if (!repost) {
          alerts.push(pendingAlert(subscription, candidate.adId, detectNewListing(candidate)))
        }
        known.push({
          adId: candidate.adId,
          imageFp: candidate.imageFp,
          titleFp: candidate.titleFp,
          locationFp: candidate.locationFp,
        })
      }
    }
  }

  const writeCost = obsCount + 1 + alerts.length
  if (executor.processingRemaining < writeCost) return false
  const statements: SqlStatement[] = []
  // A retry can deduplicate events, but cannot recover a change after its
  // observation has been overwritten by an earlier, successful batch.
  for (const alert of alerts) statements.push(eventStatement(alert, now))
  for (const entry of mainEntries) {
    statements.push(observationStatement(subscription.id, entry.state, now))
  }
  for (const state of applicableCompanionStates) {
    statements.push(observationStatement(subscription.id, state, now))
  }
  statements.push(successStatement(subscription.id, now + SEARCH_POLL_INTERVAL_MS))
  try {
    await executor.batch(statements)
  } catch (error) {
    if (isD1BudgetExhausted(error)) throw error
    logMonitorError('write search observations', error)
    await scheduleFailures(executor, [subscription], now)
    return true
  }
  return true
}

async function processSearchGroup(
  executor: MonitorD1,
  group: DueGroup,
  now: number,
  remainingRequests: number,
  deps: AlertMonitorDeps,
): Promise<GroupResult> {
  const target = group.search
  if (remainingRequests <= 0 || !target) return { requestsUsed: 0, budgetBlocked: false }
  let main: SearchResult
  try {
    main = await deps.searchAds(target.params)
  } catch (error) {
    logMonitorError('poll search', error)
    const allScheduled = await scheduleFailures(executor, group.members, now)
    return { requestsUsed: 1, budgetBlocked: !allScheduled }
  }
  let requestsUsed = 1
  let companion: SearchResult | null = null
  if (target.budget != null && requestsUsed < remainingRequests) {
    requestsUsed += 1
    try {
      companion = await deps.searchAds({ ...target.params, priceTo: null })
    } catch (error) {
      logMonitorError('poll companion search', error)
      const allScheduled = await scheduleFailures(executor, group.members, now)
      return { requestsUsed, budgetBlocked: !allScheduled }
    }
  }
  const mainEntries: SearchEntry[] = boundedSearchItems(main).map((ad) => ({
    ad,
    state: observedAdStateFromAd(ad),
    promoted: ad.badges.promoted,
  }))
  const mainIds = new Set(mainEntries.map((entry) => entry.ad.id))
  const companionStates = companion
    ? boundedSearchItems(companion)
        .filter((ad) => !mainIds.has(ad.id))
        .map((ad) => observedAdStateFromAd(ad))
        .filter((state) => fixedAmount(state.price) != null)
    : []

  let budgetBlocked = false
  for (const subscription of group.members) {
    if (executor.processingRemaining < MIN_GROUP_D1_CALLS) {
      budgetBlocked = true
      break
    }
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each member is atomic and sequential to keep fair budgeted progress
      const processed = await processSearchMember(
        executor,
        subscription,
        target,
        mainEntries,
        companionStates,
        now,
      )
      if (!processed) {
        budgetBlocked = true
        break
      }
    } catch (error) {
      if (isD1BudgetExhausted(error)) throw error
      logMonitorError('process search subscription', error)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one failure update after a member error stays within budget
      const allScheduled = await scheduleFailures(executor, [subscription], now)
      if (!allScheduled) budgetBlocked = true
      break
    }
  }
  return { requestsUsed, budgetBlocked }
}

async function processDueSubscriptions(
  executor: MonitorD1,
  now: number,
  deps: AlertMonitorDeps,
): Promise<void> {
  const rows = await loadDueSubscriptions(executor, now)
  if (rows.length === 0) return
  const groups = new Map<string, DueGroup>()
  const invalid: DueSubscriptionRow[] = []
  for (const row of rows) {
    let group: DueGroup | undefined
    if (row.kind === 'ad') {
      const adId = parseAlertAdTarget(row.target)
      if (adId == null) {
        invalid.push(row)
        continue
      }
      const key = `ad:${adId}`
      group = groups.get(key)
      if (!group) {
        group = {
          key,
          kind: 'ad',
          adId,
          search: null,
          members: [],
          earliest: row.next_check || 0,
          ownerKey: String(row.user_id),
        }
        groups.set(key, group)
      }
    } else if (row.kind === 'search') {
      const target = parseAlertSearchTarget(row.target)
      if (!target) {
        invalid.push(row)
        continue
      }
      const key = `search:${target.canonical}`
      group = groups.get(key)
      if (!group) {
        group = {
          key,
          kind: 'search',
          adId: null,
          search: target,
          members: [],
          earliest: row.next_check || 0,
          ownerKey: String(row.user_id),
        }
        groups.set(key, group)
      }
    } else {
      invalid.push(row)
      continue
    }
    group.members.push(row)
    group.earliest = Math.min(group.earliest, row.next_check || 0)
  }

  await scheduleFailures(executor, invalid, now)

  const queuesById = new Map<string, UserQueue>()
  for (const group of groups.values()) {
    const queue = queuesById.get(group.ownerKey) ?? { ownerKey: group.ownerKey, groups: [] }
    queue.groups.push(group)
    queuesById.set(group.ownerKey, queue)
  }
  const queues = [...queuesById.values()]
  for (const queue of queues) {
    queue.groups = queue.groups.toSorted(
      (a, b) => a.earliest - b.earliest || a.key.localeCompare(b.key),
    )
  }
  queues.sort((a, b) => {
    const aEarliest = a.groups[0]?.earliest ?? 0
    const bEarliest = b.groups[0]?.earliest ?? 0
    return aEarliest - bEarliest || a.ownerKey.localeCompare(b.ownerKey)
  })
  if (queues.length === 0) return

  let requestsUsed = 0
  let progressed = true
  while (requestsUsed < MAX_REQUESTS_PER_RUN && progressed) {
    progressed = false
    for (const queue of queues) {
      if (requestsUsed >= MAX_REQUESTS_PER_RUN) break
      if (executor.processingRemaining < MIN_GROUP_D1_CALLS) {
        return
      }
      const group = queue.groups.shift()
      if (!group) continue
      progressed = true
      const remaining = MAX_REQUESTS_PER_RUN - requestsUsed
      try {
        const pendingResult =
          group.kind === 'ad'
            ? processAdGroup(executor, group, now, remaining, deps)
            : processSearchGroup(executor, group, now, remaining, deps)
        // oxlint-disable-next-line eslint/no-await-in-loop -- fair round-robin scheduling is intentionally sequential and budgeted
        const result = await pendingResult
        requestsUsed += result.requestsUsed
        if (result.budgetBlocked) return
      } catch (error) {
        if (isD1BudgetExhausted(error)) return
        logMonitorError('process group', error)
      }
    }
  }
}

async function cleanupAlertMonitorData(executor: MonitorD1, now: number): Promise<void> {
  try {
    await executor.run(
      `DELETE FROM alert_events
       WHERE rowid IN (
         SELECT rowid FROM alert_events
         WHERE created_at < ?1
         ORDER BY created_at
         LIMIT ?2
       )`,
      now - EVENT_RETENTION_MS,
      MAX_CLEANUP_EVENTS,
    )
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('cleanup old events', error)
  }
  try {
    await executor.run(
      `DELETE FROM alert_observations
       WHERE rowid IN (
         SELECT rowid FROM alert_observations
         WHERE last_seen_at < ?1
         ORDER BY last_seen_at
         LIMIT ?2
       )`,
      now - OBSERVATION_RETENTION_MS,
      MAX_CLEANUP_OBSERVATIONS,
    )
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('cleanup old observations', error)
  }
  try {
    // FK cascade removes subscriptions, events and observations for stale users.
    await executor.run(
      `DELETE FROM alert_users
       WHERE user_id IN (
         SELECT u.user_id
         FROM alert_users u
         WHERE u.updated_at < ?1
           AND NOT EXISTS (
             SELECT 1 FROM sessions s
             WHERE s.user_id = u.user_id AND s.expires_at > ?2
           )
         ORDER BY u.updated_at
         LIMIT ?3
       )`,
      now - STALE_ACCOUNT_MS,
      now,
      MAX_STALE_ACCOUNTS,
    )
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('cleanup stale accounts', error)
  }
}

async function monitorAlertsInternal(env: Env, now: number, deps: AlertMonitorDeps): Promise<void> {
  const db = env.DB
  if (!db) return
  const currentNow = Number.isFinite(now) ? Math.trunc(now) : Date.now()
  const executor = new MonitorD1(db)
  const lease = await acquireMonitorLease(executor, currentNow)
  if (!lease.acquired) return
  try {
    await processDueSubscriptions(executor, currentNow, deps)
    await cleanupAlertMonitorData(executor, currentNow)
  } catch (error) {
    if (!isD1BudgetExhausted(error)) logMonitorError('run', error)
  } finally {
    await releaseMonitorLease(executor, lease, currentNow)
  }
}

/** Runs one bounded scheduled alert monitoring pass. */
export async function monitorAlerts(env: Env, now: number): Promise<void> {
  await monitorAlertsInternal(env, now, { getAdById, searchAds })
}

/** Same as monitorAlerts with injectable public-service doubles for tests. */
export async function monitorAlertsWithDeps(
  env: Env,
  now: number,
  deps: AlertMonitorDeps,
): Promise<void> {
  await monitorAlertsInternal(env, now, deps)
}
