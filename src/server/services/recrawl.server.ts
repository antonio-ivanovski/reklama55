import {
  ACCOUNT_RECRAWL_COOLDOWN_MS,
  type AccountAdRecrawlState,
  type AccountRecrawlIndexNowOutcome,
  type AccountRecrawlResult,
} from '#/lib/account'
import {
  notifyIndexNowChange,
  type IndexNowNotifyOptions,
  type IndexNowResult,
} from '#/server/indexnow.server'
import { currentRequestId } from '#/server/security.server'

import { AccountServiceError, fetchAdForEdit } from './account.server'
import { getAdById } from './ads.server'

/** At most this many open requests per account (each ad needs two manual GSC actions). */
export const RECRAWL_MAX_OPEN_PER_ACCOUNT = 5
/** Global manual Google Search Console review queue cap. */
export const RECRAWL_MAX_OPEN_TOTAL = 50
/** Completed rows are retained for the cooldown and a short operator history. */
export const RECRAWL_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
/** Unfinished requests expire so they cannot occupy queue capacity indefinitely. */
export const RECRAWL_PENDING_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** Hard bound on retained rows (open rows are bounded by the queue cap and TTL). */
export const RECRAWL_MAX_ROWS = 5_000
export const RECRAWL_CLEANUP_LIMIT = 100
const RECRAWL_TRIM_INTERVAL_MS = 60 * 60 * 1000
const RECRAWL_CRON_WINDOW_MS = 5 * 60 * 1000

export interface RecrawlSession {
  token: string
  userId: number
}

export interface RequestAdRecrawlOptions extends IndexNowNotifyOptions {
  /** Test seam; production uses the shared IndexNow notification path. */
  notify?: typeof notifyIndexNowChange
}

interface RecrawlLatestRow {
  requested_at: number
  completed_at: number | null
}

interface RecrawlLimitsRow {
  account_open: number
  total_open: number
}

interface RecrawlStateRow {
  ad_id: number
  requested_at: number
  completed_at: number | null
}

function getDb(env: Pick<Env, 'DB'> | undefined): D1Database | null {
  const db = env?.DB
  return db && typeof db.prepare === 'function' ? db : null
}

function errorFields(error: unknown): { errorName: string; errorCode?: string } {
  if (error instanceof Error) {
    const errorName = (error.name || 'Error').slice(0, 80)
    if ('code' in error && typeof error.code === 'string') {
      return { errorName, errorCode: error.code.slice(0, 80) }
    }
    return { errorName }
  }
  return { errorName: 'UnknownError' }
}

function logRecrawlFailure(scope: string, error: unknown): void {
  const requestId = currentRequestId()
  console.error(
    JSON.stringify({
      message: 'recrawl request failed',
      ...(requestId ? { requestId } : {}),
      scope,
      ...errorFields(error),
    }),
  )
}

function d1Changes(result: Pick<D1Result, 'meta'>): number {
  const meta: unknown = result.meta
  if (typeof meta === 'object' && meta !== null && 'changes' in meta) {
    const changes = meta.changes
    return typeof changes === 'number' && Number.isFinite(changes) ? changes : 0
  }
  return 0
}

const INDEX_NOW_OUTCOMES: Record<IndexNowResult, AccountRecrawlIndexNowOutcome> = {
  submitted: 'submitted',
  deduped: 'deduped',
  throttled: 'queued',
  failed: 'queued',
  disabled: 'unavailable',
  invalid: 'unavailable',
  unavailable: 'unavailable',
}

/** Maps the internal submission result to the public response/UI state. */
export function recrawlIndexNowOutcome(result: IndexNowResult): AccountRecrawlIndexNowOutcome {
  return INDEX_NOW_OUTCOMES[result]
}

async function readLatestRequest(
  db: D1Database,
  adId: number,
  userId: number,
): Promise<RecrawlLatestRow | null> {
  return await db
    .prepare(
      `SELECT requested_at, completed_at
       FROM ad_recrawl_requests
       WHERE ad_id = ? AND user_id = ?
       ORDER BY id DESC
       LIMIT 1`,
    )
    .bind(adId, userId)
    .first<RecrawlLatestRow>()
}

async function readOpenCounts(db: D1Database, userId: number): Promise<RecrawlLimitsRow> {
  const row = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END), 0) AS account_open,
         COUNT(*) AS total_open
       FROM ad_recrawl_requests
       WHERE completed_at IS NULL`,
    )
    .bind(userId)
    .first<RecrawlLimitsRow>()
  return {
    account_open: row?.account_open ?? 0,
    total_open: row?.total_open ?? 0,
  }
}

function assertWithinRecrawlLimits(
  latest: RecrawlLatestRow | null,
  counts: RecrawlLimitsRow,
  now: number,
): void {
  if (latest?.completed_at === null) {
    throw new AccountServiceError('RECRAWL_ALREADY_OPEN', 409, false)
  }
  if (latest && latest.requested_at > now - ACCOUNT_RECRAWL_COOLDOWN_MS) {
    throw new AccountServiceError('RECRAWL_COOLDOWN', 409, false)
  }
  if (counts.account_open >= RECRAWL_MAX_OPEN_PER_ACCOUNT) {
    throw new AccountServiceError('RECRAWL_LIMIT_REACHED', 429, true)
  }
  if (counts.total_open >= RECRAWL_MAX_OPEN_TOTAL) {
    throw new AccountServiceError('RECRAWL_QUEUE_FULL', 429, true)
  }
}

/**
 * Loads the latest recrawl request state for one page of My Ads items.
 * Failures are soft: the account list still renders without request badges.
 */
export async function loadAdRecrawlStates(
  env: Pick<Env, 'DB'> | undefined,
  adIds: readonly number[],
  userId: number,
  now: number = Date.now(),
): Promise<Record<number, AccountAdRecrawlState>> {
  const db = getDb(env)
  if (!db) return {}
  const unique: number[] = []
  const seen = new Set<number>()
  for (const id of adIds) {
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
    seen.add(id)
    unique.push(id)
    if (unique.length >= 100) break
  }
  if (unique.length === 0) return {}

  try {
    const placeholders = unique.map(() => '?').join(', ')
    const result = await db
      .prepare(
        `SELECT r.ad_id, r.requested_at, r.completed_at
         FROM ad_recrawl_requests r
         JOIN (
           SELECT ad_id, MAX(id) AS max_id
           FROM ad_recrawl_requests
           WHERE user_id = ? AND ad_id IN (${placeholders})
           GROUP BY ad_id
         ) latest ON r.id = latest.max_id`,
      )
      .bind(userId, ...unique)
      .all<RecrawlStateRow>()
    const states: Record<number, AccountAdRecrawlState> = {}
    for (const row of result.results ?? []) {
      states[row.ad_id] = {
        requestedAt: row.requested_at,
        pending: row.completed_at === null,
        cooldown: row.requested_at > now - ACCOUNT_RECRAWL_COOLDOWN_MS,
      }
    }
    return states
  } catch (error) {
    logRecrawlFailure('state-read', error)
    return {}
  }
}

/**
 * Records an owner-initiated recrawl request for a live ad owned by the session.
 *
 * - Ownership is verified upstream with the session token (`GetAdForEdit`);
 *   liveness uses the cached public ad service. Both missing and not-owned ads
 *   return the same 404 so ad ids are not an ownership oracle.
 * - The request row is inserted before IndexNow; throttled or failed
 *   submissions are queued by the existing IndexNow pending queue, while
 *   disabled/unavailable configurations still keep the manual GSC review row.
 * - This never writes `sitemap_ad_observations`; the listing sitemap only
 *   includes ids from real public HTML responses.
 */
export async function requestAdRecrawl(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'>,
  session: RecrawlSession,
  adId: number,
  options: RequestAdRecrawlOptions = {},
): Promise<AccountRecrawlResult> {
  if (!Number.isSafeInteger(adId) || adId <= 0) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false)
  }
  const db = getDb(env)
  if (!db) {
    throw new AccountServiceError('ACCOUNTS_UNAVAILABLE', 503, true)
  }

  const [editResult, publicResult] = await Promise.allSettled([
    fetchAdForEdit(session.token, adId),
    getAdById(adId),
  ])
  if (editResult.status === 'rejected') throw editResult.reason
  if (!editResult.value) {
    throw new AccountServiceError('RECRAWL_NOT_FOUND', 404, false)
  }
  if (publicResult.status === 'rejected') throw publicResult.reason
  if (!publicResult.value) {
    throw new AccountServiceError('RECRAWL_NOT_FOUND', 404, false)
  }

  const now = options.now ?? Date.now()
  try {
    const latest = await readLatestRequest(db, adId, session.userId)
    const counts = await readOpenCounts(db, session.userId)
    assertWithinRecrawlLimits(latest, counts, now)

    const insert = await db
      .prepare(
        `INSERT INTO ad_recrawl_requests
           (ad_id, user_id, requested_at, completed_at, index_now_result)
         SELECT ?, ?, ?, NULL, NULL
         WHERE NOT EXISTS (
           SELECT 1 FROM ad_recrawl_requests
           WHERE ad_id = ? AND user_id = ? AND completed_at IS NULL
         )
           AND (
             SELECT count(*) FROM ad_recrawl_requests
             WHERE user_id = ? AND completed_at IS NULL
           ) < ?
           AND (
             SELECT count(*) FROM ad_recrawl_requests
             WHERE completed_at IS NULL
           ) < ?
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        adId,
        session.userId,
        now,
        adId,
        session.userId,
        session.userId,
        RECRAWL_MAX_OPEN_PER_ACCOUNT,
        RECRAWL_MAX_OPEN_TOTAL,
      )
      .run()
    if (d1Changes(insert) <= 0) {
      const [latestAfter, countsAfter] = await Promise.all([
        readLatestRequest(db, adId, session.userId),
        readOpenCounts(db, session.userId),
      ])
      assertWithinRecrawlLimits(latestAfter, countsAfter, now)
      // The partial unique index or a concurrent cap change blocked the insert.
      throw new AccountServiceError('RECRAWL_ALREADY_OPEN', 409, false)
    }
  } catch (error) {
    if (error instanceof AccountServiceError) throw error
    logRecrawlFailure('request-store', error)
    throw new AccountServiceError('ACCOUNTS_UNAVAILABLE', 503, true)
  }

  const { notify, ...notifyOptions } = options
  const notifyIndexNow = notify ?? notifyIndexNowChange
  let indexNowResult: IndexNowResult
  try {
    indexNowResult = await notifyIndexNow(env, [`/mk/ad/${adId}`, `/en/ad/${adId}`], {
      ...notifyOptions,
      now,
    })
  } catch (error) {
    logRecrawlFailure('indexnow', error)
    indexNowResult = 'unavailable'
  }

  try {
    await db
      .prepare(
        `UPDATE ad_recrawl_requests
         SET index_now_result = ?
         WHERE id = (
           SELECT id FROM ad_recrawl_requests
           WHERE ad_id = ? AND user_id = ? AND requested_at = ?
           ORDER BY id DESC
           LIMIT 1
         )`,
      )
      .bind(indexNowResult, adId, session.userId, now)
      .run()
  } catch (error) {
    logRecrawlFailure('state-write', error)
  }

  return {
    ok: true,
    adId,
    requestedAt: now,
    indexNow: recrawlIndexNowOutcome(indexNowResult),
  }
}

/**
 * Bounded cleanup for the recrawl table (scheduled handler, never per request):
 * expire stale open requests, drop completed rows past retention and enforce a
 * hard row cap. Failures are logged and never block the scheduled run.
 */
export async function cleanupRecrawlRequests(
  env: Pick<Env, 'DB'> | undefined,
  now: number,
): Promise<void> {
  const db = getDb(env)
  if (!db) return
  try {
    await db
      .prepare(
        `DELETE FROM ad_recrawl_requests
         WHERE id IN (
           SELECT id FROM ad_recrawl_requests
           WHERE completed_at IS NULL AND requested_at <= ?
           ORDER BY requested_at ASC, id ASC
           LIMIT ?
         )`,
      )
      .bind(now - RECRAWL_PENDING_TTL_MS, RECRAWL_CLEANUP_LIMIT)
      .run()
    await db
      .prepare(
        `DELETE FROM ad_recrawl_requests
         WHERE id IN (
           SELECT id FROM ad_recrawl_requests
           WHERE completed_at IS NOT NULL AND completed_at <= ?
           ORDER BY completed_at ASC, id ASC
           LIMIT ?
         )`,
      )
      .bind(now - RECRAWL_RETENTION_MS, RECRAWL_CLEANUP_LIMIT)
      .run()
    // Only trim completed rows, never the operator's pending work items. The
    // table count runs hourly (first five-minute cron tick) to keep the
    // scheduled handler cheap while the table is small.
    if (now % RECRAWL_TRIM_INTERVAL_MS < RECRAWL_CRON_WINDOW_MS) {
      await db
        .prepare(
          `DELETE FROM ad_recrawl_requests
           WHERE id IN (
             SELECT id FROM ad_recrawl_requests
             WHERE completed_at IS NOT NULL
             ORDER BY completed_at ASC, id ASC
             LIMIT MAX(0, (SELECT count(*) FROM ad_recrawl_requests) - ?)
           )`,
        )
        .bind(RECRAWL_MAX_ROWS)
        .run()
    }
  } catch (error) {
    logRecrawlFailure('cleanup', error)
  }
}
