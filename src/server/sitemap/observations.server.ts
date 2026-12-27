import {
  isKnownStaticSitemapPath,
  isNoindexObservableSitemapPath,
  normalizeSitemapAdIds,
  SITEMAP_LISTING_MAX_IDS,
} from '#/server/api/sitemap'
import {
  notifyIndexNowChange,
  type IndexNowNotifyOptions,
  type IndexNowResult,
} from '#/server/indexnow.server'
import { currentRequestId } from '#/server/security.server'

/** Short observation windows; stale rows are ignored by reads and pruned opportunistically. */
export const SITEMAP_AD_TTL_MS = 24 * 60 * 60 * 1000
export const SITEMAP_NOINDEX_TTL_MS = 24 * 60 * 60 * 1000
export const SITEMAP_NOINDEX_MAX_PATHS = 512
export const SITEMAP_CLEANUP_LIMIT = 100

export type CanonicalAdLocale = 'mk' | 'en'

export interface CanonicalAdObservation {
  locale: CanonicalAdLocale
  id: number
  outcome: 'seen' | 'missing'
}

export type SitemapObservationOptions = IndexNowNotifyOptions

export interface SitemapObservationResult {
  changed: boolean
  indexNow: IndexNowResult | null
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

function logSitemapFailure(scope: string, error: unknown): void {
  const requestId = currentRequestId()
  console.error(
    JSON.stringify({
      message: 'sitemap observation failed',
      ...(requestId ? { requestId } : {}),
      scope,
      ...errorFields(error),
    }),
  )
}

function getDb(env: Pick<Env, 'DB'> | undefined): D1Database | null {
  const db = env?.DB as D1Database | undefined
  return db && typeof db.prepare === 'function' ? db : null
}

async function notifyChangedPath(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'>,
  path: string,
  options: SitemapObservationOptions,
  now: number,
): Promise<IndexNowResult | null> {
  try {
    return await notifyIndexNowChange(env, [path], { ...options, now })
  } catch (error) {
    logSitemapFailure('indexnow', error)
    return 'failed'
  }
}

async function pruneAdObservations(db: D1Database, cutoff: number): Promise<void> {
  try {
    await db
      .prepare(
        `DELETE FROM sitemap_ad_observations
         WHERE ad_id IN (
           SELECT ad_id FROM sitemap_ad_observations WHERE last_seen_at < ? LIMIT ?
         )`,
      )
      .bind(cutoff, SITEMAP_CLEANUP_LIMIT)
      .run()
    await db
      .prepare(
        `DELETE FROM sitemap_ad_observations
         WHERE ad_id IN (
           SELECT ad_id FROM sitemap_ad_observations
           ORDER BY last_seen_at DESC, ad_id DESC
           LIMIT -1 OFFSET ?
         )`,
      )
      .bind(SITEMAP_LISTING_MAX_IDS)
      .run()
  } catch (error) {
    logSitemapFailure('ad-prune', error)
  }
}

async function pruneNoindexObservations(db: D1Database, now: number): Promise<void> {
  try {
    await db
      .prepare(
        `DELETE FROM sitemap_noindex_observations
         WHERE path IN (
           SELECT path FROM sitemap_noindex_observations WHERE expires_at <= ? LIMIT ?
         )`,
      )
      .bind(now, SITEMAP_CLEANUP_LIMIT)
      .run()
  } catch (error) {
    logSitemapFailure('noindex-prune', error)
  }
}

/**
 * Records one real canonical ad HTML response. Only transitions into or out of
 * the recent observed set are actual sitemap changes eligible for IndexNow.
 */
export async function recordCanonicalAdObservation(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'> | undefined,
  observation: CanonicalAdObservation,
  options: SitemapObservationOptions = {},
): Promise<SitemapObservationResult> {
  const { id, locale, outcome } = observation
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    (locale !== 'mk' && locale !== 'en') ||
    (outcome !== 'seen' && outcome !== 'missing')
  ) {
    return { changed: false, indexNow: null }
  }
  const db = getDb(env)
  if (!db || !env) return { changed: false, indexNow: null }

  const now = options.now ?? Date.now()
  const cutoff = now - SITEMAP_AD_TTL_MS
  let changed = false

  try {
    const row = await db
      .prepare('SELECT last_seen_at FROM sitemap_ad_observations WHERE ad_id = ?')
      .bind(id)
      .first<{ last_seen_at: number }>()
    const activeBefore =
      row !== null &&
      typeof row.last_seen_at === 'number' &&
      Number.isFinite(row.last_seen_at) &&
      row.last_seen_at >= cutoff

    if (outcome === 'seen') {
      // Coalesce frequent views without skipping removals.
      if (row && row.last_seen_at > now - 300_000) return { changed: false, indexNow: null }
      await db
        .prepare(
          `INSERT INTO sitemap_ad_observations (ad_id, first_seen_at, last_seen_at)
           VALUES (?, ?, ?)
           ON CONFLICT(ad_id) DO UPDATE SET
             first_seen_at = CASE
               WHEN sitemap_ad_observations.last_seen_at < ? THEN excluded.first_seen_at
               ELSE sitemap_ad_observations.first_seen_at
             END,
             last_seen_at = excluded.last_seen_at
           WHERE excluded.last_seen_at > sitemap_ad_observations.last_seen_at`,
        )
        .bind(id, now, now, cutoff)
        .run()
      changed = !activeBefore
    } else if (row !== null) {
      await db.prepare('DELETE FROM sitemap_ad_observations WHERE ad_id = ?').bind(id).run()
      changed = activeBefore
    }
  } catch (error) {
    logSitemapFailure('ad', error)
    return { changed: false, indexNow: null }
  }

  if (changed && outcome === 'seen') {
    await pruneAdObservations(db, cutoff)
  }
  const indexNow = changed
    ? await notifyChangedPath(env, `/${locale}/ad/${id}`, options, now)
    : null
  return { changed, indexNow }
}

/** Recent observed public ad ids for `/sitemap-ads.xml`, newest first and hard-capped. */
export async function loadSitemapAdIds(
  env: Pick<Env, 'DB'> | undefined,
  now: number = Date.now(),
  limit: number = SITEMAP_LISTING_MAX_IDS,
): Promise<number[]> {
  const db = getDb(env)
  const cap = Math.max(0, Math.min(SITEMAP_LISTING_MAX_IDS, Math.trunc(limit)))
  if (!db || cap === 0) return []
  try {
    const rows = await db
      .prepare(
        `SELECT ad_id FROM sitemap_ad_observations
         WHERE last_seen_at >= ?
         ORDER BY last_seen_at DESC, ad_id DESC
         LIMIT ?`,
      )
      .bind(now - SITEMAP_AD_TTL_MS, cap)
      .all<{ ad_id: number }>()
    const raw = (rows.results ?? []).map((row) => row.ad_id)
    return normalizeSitemapAdIds(raw, cap)
  } catch (error) {
    logSitemapFailure('ad-load', error)
    return []
  }
}

export async function hasRecentSitemapAds(
  env: Pick<Env, 'DB'> | undefined,
  now: number = Date.now(),
): Promise<boolean> {
  return (await loadSitemapAdIds(env, now, 1)).length > 0
}

/**
 * Records a bounded, recent robots observation for a known static sitemap
 * path. A pair is omitted from `/sitemap-pages.xml` while either locale is
 * observed as `noindex`; explicit `index` observations clear the suppression.
 */
export async function recordNoindexObservation(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'> | undefined,
  path: string,
  outcome: 'noindex' | 'index',
  options: SitemapObservationOptions = {},
): Promise<SitemapObservationResult> {
  if (!isNoindexObservableSitemapPath(path) || (outcome !== 'noindex' && outcome !== 'index')) {
    return { changed: false, indexNow: null }
  }
  const db = getDb(env)
  if (!db || !env) return { changed: false, indexNow: null }

  const now = options.now ?? Date.now()
  let changed = false

  try {
    const row = await db
      .prepare('SELECT expires_at FROM sitemap_noindex_observations WHERE path = ?')
      .bind(path)
      .first<{ expires_at: number }>()
    const activeBefore =
      row !== null &&
      typeof row.expires_at === 'number' &&
      Number.isFinite(row.expires_at) &&
      row.expires_at > now

    if (outcome === 'noindex') {
      await db
        .prepare(
          `INSERT INTO sitemap_noindex_observations (path, observed_at, expires_at)
           VALUES (?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             observed_at = excluded.observed_at,
             expires_at = excluded.expires_at`,
        )
        .bind(path, now, now + SITEMAP_NOINDEX_TTL_MS)
        .run()
      changed = !activeBefore
    } else if (row !== null) {
      await db.prepare('DELETE FROM sitemap_noindex_observations WHERE path = ?').bind(path).run()
      changed = activeBefore
    }
  } catch (error) {
    logSitemapFailure('noindex', error)
    return { changed: false, indexNow: null }
  }

  const indexNow = changed ? await notifyChangedPath(env, path, options, now) : null
  if (outcome === 'noindex') await pruneNoindexObservations(db, now)
  return { changed, indexNow }
}

/** Bounded recent noindex observations used to suppress static sitemap pairs. */
export async function loadSuppressedSitemapPaths(
  env: Pick<Env, 'DB'> | undefined,
  now: number = Date.now(),
): Promise<Set<string>> {
  const db = getDb(env)
  if (!db) return new Set()
  try {
    const result = await db
      .prepare(
        `SELECT path FROM sitemap_noindex_observations
         WHERE expires_at > ?
         ORDER BY path
         LIMIT ?`,
      )
      .bind(now, SITEMAP_NOINDEX_MAX_PATHS)
      .all<{ path: string }>()
    const paths = new Set<string>()
    for (const row of result.results ?? []) {
      if (isKnownStaticSitemapPath(row.path)) paths.add(row.path)
    }
    return paths
  } catch (error) {
    logSitemapFailure('noindex-load', error)
    return new Set()
  }
}
