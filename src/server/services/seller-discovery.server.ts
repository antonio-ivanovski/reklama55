import type { AccountSellerIndexingState } from '#/lib/account'
import type { SellerAdPreview, SellerProfile } from '#/lib/domain'
import {
  INDEXNOW_MAX_URLS,
  notifyIndexNowChange,
  type IndexNowNotifyOptions,
  type IndexNowResult,
} from '#/server/indexnow.server'
import { currentRequestId } from '#/server/security.server'

import type { SellerSitemapGroup } from '../api/sitemap'
import { AccountServiceError } from './account.server'
import { getSellerProfile } from './sellers.server'

/** Profiles refreshed per scheduled run (oldest attempt first). */
export const SELLER_DISCOVERY_REFRESH_BATCH = 2
/** A profile becomes due again after this interval. */
export const SELLER_DISCOVERY_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000
/** Sitemap entries are dropped if the last successful refresh is older than this. */
export const SELLER_DISCOVERY_FRESH_MS = 7 * 24 * 60 * 60 * 1000
/** Global cap on opted-in profiles. */
export const SELLER_DISCOVERY_MAX_PROFILES = 100
/** Per-profile public ad snapshot cap (newest ids kept first). */
export const SELLER_DISCOVERY_MAX_ADS_PER_PROFILE = 1_000
/** Sitemap child caps. */
export const SELLER_DISCOVERY_SITEMAP_MAX_PROFILES = 100
export const SELLER_DISCOVERY_SITEMAP_MAX_ADS = 10_000
const SNAPSHOT_INSERT_CHUNK = 30
const INDEXNOW_PROFILE_SLOTS = 2

export interface SellerDiscoveryProfileRow {
  seller_id: number
  user_id: number
  enabled_at: number
  attempted_at: number | null
  synced_at: number | null
  ads_count: number
}

export interface SetSellerIndexingOptions {
  now?: number
  loadProfile?: (sellerId: number) => Promise<SellerProfile | null>
  notify?: typeof notifyIndexNowChange
  notifyOptions?: IndexNowNotifyOptions
}

export interface RefreshSellerDiscoveryOptions {
  now?: number
  loadProfile?: (sellerId: number) => Promise<SellerProfile | null>
  notify?: typeof notifyIndexNowChange
  notifyOptions?: IndexNowNotifyOptions
}

export interface SellerDiscoveryRefreshSummary {
  attempted: number
  refreshed: number
  failed: number
}

type SellerDiscoveryEnv = Pick<Env, 'DB'> & Partial<Pick<Env, 'INDEXNOW_KEY'>>

export async function getSellerDiscoveryRuntimeEnv(): Promise<SellerDiscoveryEnv | null> {
  try {
    const mod = await import('cloudflare:workers')
    return mod.env ?? null
  } catch {
    return null
  }
}

function getDb(env: Pick<Env, 'DB'> | null | undefined): D1Database | null {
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

function logSellerDiscoveryFailure(scope: string, error: unknown): void {
  const requestId = currentRequestId()
  console.error(
    JSON.stringify({
      message: 'seller discovery failed',
      ...(requestId ? { requestId } : {}),
      scope,
      ...errorFields(error),
    }),
  )
}

export function sellerProfilePaths(sellerId: number): string[] {
  return [`/mk/seller/${sellerId}`, `/en/seller/${sellerId}`]
}

function normalizeProfileAdIds(ads: readonly SellerAdPreview[]): number[] {
  const seen = new Set<number>()
  const ids: number[] = []
  for (const ad of ads) {
    if (!Number.isSafeInteger(ad.id) || ad.id <= 0 || seen.has(ad.id)) continue
    seen.add(ad.id)
    ids.push(ad.id)
  }
  // Sort before slicing so a capped snapshot always keeps the newest ids,
  // regardless of the order the public profile endpoint returns them in.
  return ids.toSorted((a, b) => b - a).slice(0, SELLER_DISCOVERY_MAX_ADS_PER_PROFILE)
}

async function readProfileForUser(
  db: D1Database,
  userId: number,
): Promise<SellerDiscoveryProfileRow | null> {
  return await db
    .prepare(
      `SELECT seller_id, user_id, enabled_at, attempted_at, synced_at, ads_count
       FROM seller_discovery_profiles
       WHERE user_id = ?
       LIMIT 1`,
    )
    .bind(userId)
    .first<SellerDiscoveryProfileRow>()
}

async function readProfileAdIds(db: D1Database, sellerId: number): Promise<number[]> {
  const result = await db
    .prepare('SELECT ad_id FROM seller_discovery_ads WHERE seller_id = ? ORDER BY ad_id DESC')
    .bind(sellerId)
    .all<{ ad_id: number }>()
  return (result.results ?? []).map((row) => row.ad_id)
}

function snapshotStatements(
  db: D1Database,
  input: {
    sellerId: number
    userId: number
    adIds: readonly number[]
    now: number
    attemptedAt: number
    syncedAt: number
    replaceAds: boolean
  },
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = []
  if (input.replaceAds) {
    statements.push(
      db.prepare('DELETE FROM seller_discovery_ads WHERE seller_id = ?').bind(input.sellerId),
    )
    for (let offset = 0; offset < input.adIds.length; offset += SNAPSHOT_INSERT_CHUNK) {
      const chunk = input.adIds.slice(offset, offset + SNAPSHOT_INSERT_CHUNK)
      const placeholders = chunk.map(() => '(?, ?, ?)').join(', ')
      statements.push(
        db
          .prepare(
            `INSERT INTO seller_discovery_ads (seller_id, ad_id, seen_at) VALUES ${placeholders}`,
          )
          .bind(...chunk.flatMap((adId) => [input.sellerId, adId, input.now])),
      )
    }
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO seller_discovery_profiles
           (seller_id, user_id, enabled_at, attempted_at, synced_at, ads_count)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(seller_id) DO UPDATE SET
           attempted_at = excluded.attempted_at,
           synced_at = excluded.synced_at,
           ads_count = excluded.ads_count`,
      )
      .bind(
        input.sellerId,
        input.userId,
        input.now,
        input.attemptedAt,
        input.syncedAt,
        input.adIds.length,
      ),
  )
  return statements
}

async function storeSellerSnapshot(
  db: D1Database,
  input: {
    sellerId: number
    userId: number
    adIds: readonly number[]
    now: number
    attemptedAt: number
    syncedAt: number
    replaceAds?: boolean
  },
): Promise<void> {
  await db.batch(snapshotStatements(db, { ...input, replaceAds: input.replaceAds ?? true }))
}

async function markProfileAttempt(
  db: D1Database,
  sellerId: number,
  attemptedAt: number,
): Promise<void> {
  await db
    .prepare('UPDATE seller_discovery_profiles SET attempted_at = ? WHERE seller_id = ?')
    .bind(attemptedAt, sellerId)
    .run()
}

/**
 * Reads the account's profile indexing state and public-profile availability.
 * The public profile lookup is cached; D1 errors fail soft for reads.
 */
export async function getAccountSellerIndexingState(
  env: Pick<Env, 'DB'> | null | undefined,
  userId: number,
  options: {
    profile?: SellerProfile | null
  } = {},
): Promise<AccountSellerIndexingState> {
  let row: SellerDiscoveryProfileRow | null = null
  const db = getDb(env)
  if (db) {
    try {
      row = await readProfileForUser(db, userId)
    } catch (error) {
      logSellerDiscoveryFailure('state-read', error)
    }
  }
  const profile = 'profile' in options ? (options.profile ?? null) : await getSellerProfile(userId)
  const available = profile !== null && profile.ads.length > 0
  return {
    available,
    enabled: row !== null,
    sellerId: available ? userId : null,
    adsCount: row?.ads_count ?? (available ? profile.ads.length : 0),
    lastSyncedAt: row?.synced_at ?? null,
  }
}

/**
 * Enables or disables profile-level discovery for the signed-in account.
 * Enabling requires a public Premium seller profile with active listings and
 * seeds the current public ad snapshot immediately; periodic refreshes keep
 * it current. No indexing outcome is guaranteed to any search engine.
 */
export async function setAccountSellerIndexingState(
  env: SellerDiscoveryEnv,
  userId: number,
  enabled: boolean,
  options: SetSellerIndexingOptions = {},
): Promise<AccountSellerIndexingState> {
  const db = getDb(env)
  if (!db) throw new AccountServiceError('ACCOUNTS_UNAVAILABLE', 503, true)
  const now = options.now ?? Date.now()
  const loadProfile = options.loadProfile ?? getSellerProfile
  const notify = options.notify ?? notifyIndexNowChange

  try {
    const existing = await readProfileForUser(db, userId)
    if (enabled) {
      const profile = await loadProfile(userId)
      if (!profile || profile.ads.length === 0) {
        throw new AccountServiceError('SELLER_INDEXING_UNAVAILABLE', 409, false)
      }
      if (!existing) {
        const count = await db
          .prepare('SELECT count(*) AS count FROM seller_discovery_profiles')
          .first<{ count: number }>()
        if ((count?.count ?? 0) >= SELLER_DISCOVERY_MAX_PROFILES) {
          throw new AccountServiceError('SELLER_INDEXING_LIMIT_REACHED', 429, true)
        }
      }
      const adIds = normalizeProfileAdIds(profile.ads)
      await storeSellerSnapshot(db, {
        sellerId: userId,
        userId,
        adIds,
        now,
        attemptedAt: now,
        syncedAt: now,
      })
      if (!existing) {
        try {
          await notify(env, sellerProfilePaths(userId), { ...options.notifyOptions, now })
        } catch (error) {
          logSellerDiscoveryFailure('indexnow-enable', error)
        }
      }
      return {
        available: true,
        enabled: true,
        sellerId: userId,
        adsCount: adIds.length,
        lastSyncedAt: now,
      }
    }

    if (existing) {
      await db.batch([
        db.prepare('DELETE FROM seller_discovery_ads WHERE seller_id = ?').bind(userId),
        db.prepare('DELETE FROM seller_discovery_profiles WHERE user_id = ?').bind(userId),
      ])
      try {
        await notify(env, sellerProfilePaths(userId), { ...options.notifyOptions, now })
      } catch (error) {
        logSellerDiscoveryFailure('indexnow-disable', error)
      }
    }
    let profile: SellerProfile | null = null
    try {
      profile = await loadProfile(userId)
    } catch (error) {
      logSellerDiscoveryFailure('profile-read', error)
    }
    return await getAccountSellerIndexingState(env, userId, { profile })
  } catch (error) {
    if (error instanceof AccountServiceError) throw error
    logSellerDiscoveryFailure('state-write', error)
    throw new AccountServiceError('ACCOUNTS_UNAVAILABLE', 503, true)
  }
}

/** Whether a seller profile is opted into search discovery (D1 only, fail soft). */
export async function isSellerProfileIndexable(
  sellerId: number,
  env?: Pick<Env, 'DB'> | null,
): Promise<boolean> {
  if (!Number.isSafeInteger(sellerId) || sellerId <= 0) return false
  const resolved = env === undefined ? await getSellerDiscoveryRuntimeEnv() : env
  const db = getDb(resolved)
  if (!db) return false
  try {
    const row = await db
      .prepare('SELECT 1 AS enabled FROM seller_discovery_profiles WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<{ enabled: number }>()
    return row !== null
  } catch (error) {
    logSellerDiscoveryFailure('indexable-read', error)
    return false
  }
}

/**
 * Bounded periodic refresh for opted-in seller profiles (scheduled handler).
 * Reads only public seller-profile data, replaces each snapshot atomically,
 * and submits the profile plus new ad URLs to IndexNow (best effort). Never
 * polls private account data or the catalog.
 */
export async function refreshSellerDiscoveryProfiles(
  env: SellerDiscoveryEnv | null | undefined,
  options: RefreshSellerDiscoveryOptions = {},
): Promise<SellerDiscoveryRefreshSummary> {
  const db = getDb(env)
  const summary: SellerDiscoveryRefreshSummary = { attempted: 0, refreshed: 0, failed: 0 }
  if (!db || !env) return summary
  const now = options.now ?? Date.now()
  const loadProfile = options.loadProfile ?? getSellerProfile
  const notify = options.notify ?? notifyIndexNowChange

  let due: number[] = []
  try {
    const rows = await db
      .prepare(
        `SELECT seller_id FROM seller_discovery_profiles
         WHERE attempted_at IS NULL OR attempted_at <= ?
         ORDER BY COALESCE(attempted_at, 0) ASC, seller_id ASC
         LIMIT ?`,
      )
      .bind(now - SELLER_DISCOVERY_REFRESH_INTERVAL_MS, SELLER_DISCOVERY_REFRESH_BATCH)
      .all<{ seller_id: number }>()
    due = (rows.results ?? []).map((row) => row.seller_id)
  } catch (error) {
    logSellerDiscoveryFailure('due-read', error)
    return summary
  }

  for (const sellerId of due) {
    summary.attempted += 1
    try {
      // Bounded sequential work (max two profiles) keeps upstream and IndexNow
      // calls ordered; parallel refreshes would contend for the global cooldown.
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded sequential refresh
      const previousAdIds = await readProfileAdIds(db, sellerId)
      const previousIds = new Set(previousAdIds)
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded sequential refresh
      const profile = await loadProfile(sellerId)
      const adIds = profile ? normalizeProfileAdIds(profile.ads) : []
      const newAdIds = adIds.filter((id) => !previousIds.has(id))
      const sameSnapshot =
        previousAdIds.length === adIds.length &&
        previousAdIds.every((adId, index) => adId === adIds[index])
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded sequential refresh
      await storeSellerSnapshot(db, {
        sellerId,
        userId: sellerId,
        adIds,
        now,
        attemptedAt: now,
        syncedAt: now,
        replaceAds: !sameSnapshot,
      })
      summary.refreshed += 1

      if (adIds.length > 0 && newAdIds.length > 0) {
        const paths = sellerProfilePaths(sellerId)
        const slots = Math.max(0, INDEXNOW_MAX_URLS - INDEXNOW_PROFILE_SLOTS)
        for (const adId of newAdIds.slice(0, Math.floor(slots / 2))) {
          paths.push(`/mk/ad/${adId}`, `/en/ad/${adId}`)
        }
        try {
          // oxlint-disable-next-line eslint/no-await-in-loop -- bounded sequential refresh
          await notify(env, paths, { ...options.notifyOptions, now })
        } catch (error) {
          logSellerDiscoveryFailure('indexnow-refresh', error)
        }
      }
    } catch (error) {
      summary.failed += 1
      logSellerDiscoveryFailure('refresh-profile', error)
      try {
        // oxlint-disable-next-line eslint/no-await-in-loop -- bounded sequential refresh
        await markProfileAttempt(db, sellerId, now)
      } catch (attemptError) {
        logSellerDiscoveryFailure('attempt-write', attemptError)
      }
    }
  }
  return summary
}

/**
 * Loads bounded seller-profile sitemap groups from D1 only (never upstream).
 * Profiles whose snapshot is older than the freshness window are omitted.
 */
export async function loadSellerSitemapGroups(
  env: Pick<Env, 'DB'> | null | undefined,
  now: number = Date.now(),
): Promise<SellerSitemapGroup[]> {
  const db = getDb(env)
  if (!db) return []
  const freshAfter = now - SELLER_DISCOVERY_FRESH_MS
  try {
    const profiles = await db
      .prepare(
        `SELECT seller_id FROM seller_discovery_profiles
         WHERE synced_at IS NOT NULL AND synced_at >= ? AND ads_count > 0
         ORDER BY enabled_at ASC, seller_id ASC
         LIMIT ?`,
      )
      .bind(freshAfter, SELLER_DISCOVERY_SITEMAP_MAX_PROFILES)
      .all<{ seller_id: number }>()
    const groups: SellerSitemapGroup[] = (profiles.results ?? []).map((row) => ({
      sellerId: row.seller_id,
      adIds: [],
    }))
    if (groups.length === 0) return []
    const bySeller = new Map(groups.map((group) => [group.sellerId, group]))
    // Allocate the total ad budget fairly across the fresh profiles so one
    // large seller cannot starve later ones; every profile pair is still emitted.
    const perProfileCap = Math.max(
      1,
      Math.min(
        SELLER_DISCOVERY_MAX_ADS_PER_PROFILE,
        Math.floor(SELLER_DISCOVERY_SITEMAP_MAX_ADS / groups.length),
      ),
    )
    const ads = await db
      .prepare(
        `SELECT seller_id, ad_id FROM (
           SELECT a.seller_id AS seller_id, a.ad_id AS ad_id,
                  ROW_NUMBER() OVER (
                    PARTITION BY a.seller_id ORDER BY a.ad_id DESC
                  ) AS rank
           FROM seller_discovery_ads a
           JOIN seller_discovery_profiles p ON p.seller_id = a.seller_id
           WHERE p.synced_at IS NOT NULL AND p.synced_at >= ? AND p.ads_count > 0
         )
         WHERE rank <= ?
         ORDER BY seller_id ASC, ad_id DESC
         LIMIT ?`,
      )
      .bind(freshAfter, perProfileCap, SELLER_DISCOVERY_SITEMAP_MAX_ADS)
      .all<{ seller_id: number; ad_id: number }>()
    let total = 0
    for (const row of ads.results ?? []) {
      if (total >= SELLER_DISCOVERY_SITEMAP_MAX_ADS) break
      const group = bySeller.get(row.seller_id)
      if (!group) continue
      group.adIds.push(row.ad_id)
      total += 1
    }
    return groups
  } catch (error) {
    logSellerDiscoveryFailure('sitemap-read', error)
    return []
  }
}

/** Cheap existence check for the sitemap index (D1 only). */
export async function hasSellerSitemapEntries(
  env: Pick<Env, 'DB'> | null | undefined,
  now: number = Date.now(),
): Promise<boolean> {
  const db = getDb(env)
  if (!db) return false
  try {
    const row = await db
      .prepare(
        `SELECT seller_id FROM seller_discovery_profiles
         WHERE synced_at IS NOT NULL AND synced_at >= ? AND ads_count > 0
         LIMIT 1`,
      )
      .bind(now - SELLER_DISCOVERY_FRESH_MS)
      .first<{ seller_id: number }>()
    return row !== null
  } catch (error) {
    logSellerDiscoveryFailure('sitemap-exists', error)
    return false
  }
}

export type { IndexNowResult }
