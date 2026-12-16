import type { DisplayCurrency } from './currency'
import type { AdBadges, AdImageSet, AdSummary, CurrencyCode, Price, PriceKind } from './domain'
import { applyPricePlausibility } from './price-plausibility'
import type { SearchUrlState } from './search-params'
import { buildSearchQueryString, parseSearchUrl } from './search-params'

export interface SavedAd {
  ad: AdSummary
  note: string
  collectionIds: string[]
  savedAt: string
}

export interface Collection {
  id: string
  name: string
  createdAt: string
}

export interface SavedSearch {
  id: string
  label: string
  search: SearchUrlState
  createdAt: string
}

export interface CompareEntry {
  id: number
  ad: AdSummary
  addedAt: string
}

export interface RecentSearch {
  id: string
  label: string
  search: SearchUrlState
  searchedAt: string
}

export interface RecentlyViewedAd {
  ad: AdSummary
  viewedAt: number
}

export interface LocalData {
  version: 3
  savedAds: Record<string, SavedAd>
  collections: Record<string, Collection>
  savedSearches: Record<string, SavedSearch>
  compare: CompareEntry[]
  recentSearches: RecentSearch[]
  recentlyViewed: RecentlyViewedAd[]
  displayCurrency: DisplayCurrency
  drafts: Record<string, unknown>
  linkedAccountId: number | null
  pendingSavedAds: Record<string, true>
  pendingSavedSearches: Record<string, true>
}

export interface LocalSnapshot extends LocalData {
  hydrated: boolean
}

export type LocalPersistenceStatus = 'idle' | 'saving' | 'saved' | 'error'

export type LocalPersistenceErrorCode = 'quota' | 'unavailable' | 'write-failed'

export type LocalPersistenceBackend = 'indexeddb' | 'localStorage' | null

export interface LocalPersistenceSnapshot {
  status: LocalPersistenceStatus
  pending: boolean
  error: string | null
  errorCode: LocalPersistenceErrorCode | null
  backend: LocalPersistenceBackend
  revision: number
}

export const MAX_COMPARE = 4
export const MAX_RECENT_SEARCHES = 10
export const MAX_RECENTLY_VIEWED = 12
export const STORAGE_VERSION = 3

const DB_NAME = 'reklama55-store'
const DB_VERSION = 1
const STORE_NAME = 'kv'
const STORE_KEY = 'data'
const STORAGE_KEY = 'reklama55:data:v1'
const CHANNEL_NAME = 'reklama55:store'
const PERSIST_META_KEY = '__localStore'
const MAX_META_KEYS_PER_MAP = 1000
const MAX_META_KEY_LENGTH = 200
const MAX_META_STAMP_LENGTH = 80
const MAX_TOMBSTONES_PER_MAP = 500
const MAX_TOMBSTONE_AGE_MS = 30 * 24 * 60 * 60 * 1000

const MAX_SAVED_ADS = 500
const MAX_COLLECTIONS = 100
const MAX_SAVED_SEARCHES = 200
const MAX_DRAFTS = 100
const MAX_NOTE_LENGTH = 1000
const MAX_COLLECTION_NAME_LENGTH = 60
const MAX_LABEL_LENGTH = 80
const MAX_DRAFT_KEY_LENGTH = 100
const MAX_ID_LENGTH = 100
const MAX_TIMESTAMP_LENGTH = 40
const EPOCH_ISO = new Date(0).toISOString()

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nowIso(): string {
  return new Date().toISOString()
}

function createId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall through to the non-cryptographic id generator below.
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sameStringArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function normalizeNote(note: string): string {
  return note.trim().slice(0, MAX_NOTE_LENGTH)
}

function normalizeCollectionName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length < 2) {
    throw new Error('Collection name must be between 2 and 60 characters')
  }
  return trimmed.slice(0, MAX_COLLECTION_NAME_LENGTH)
}

function cloneJsonValue(value: unknown): { ok: true; value: unknown } | { ok: false } {
  try {
    const text = JSON.stringify(value)
    if (text === undefined) return { ok: false }
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

function stringifyData(data: LocalData): string | null {
  try {
    return JSON.stringify(data)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Search canonicalization
// ---------------------------------------------------------------------------

function finalizeSearch(parsed: SearchUrlState): { search: SearchUrlState; key: string } {
  const search: SearchUrlState = { ...parsed }
  // Saved/recent searches always reset paging and drop the display view.
  delete search.page
  delete search.view
  return { search, key: buildSearchQueryString(search) }
}

function canonicalizeSearch(search: SearchUrlState): { search: SearchUrlState; key: string } {
  return finalizeSearch(parseSearchUrl(search))
}

function canonicalizeRawSearch(raw: Record<string, unknown>): {
  search: SearchUrlState
  key: string
} {
  return finalizeSearch(parseSearchUrl(raw))
}

function searchKeyOf(search: SearchUrlState): string {
  return canonicalizeSearch(search).key
}

function normalizeLabel(label: string, search: SearchUrlState): string {
  const trimmed = label.trim().slice(0, MAX_LABEL_LENGTH)
  if (trimmed) return trimmed
  const q = search.q?.trim().slice(0, MAX_LABEL_LENGTH)
  if (q) return q
  return 'Search'
}

// ---------------------------------------------------------------------------
// Sanitization
// ---------------------------------------------------------------------------

function sanitizePrice(value: unknown): Price | null {
  if (!isRecord(value)) return null
  const kindValue = value.kind
  const kind: PriceKind =
    kindValue === 'fixed' || kindValue === 'negotiable' ? kindValue : 'unknown'
  const currencyValue = value.currency
  const currency: CurrencyCode =
    currencyValue === 'EUR' || currencyValue === 'MKD' || currencyValue === 'USD'
      ? currencyValue
      : 'UNKNOWN'
  return {
    kind,
    amount: toFiniteNumber(value.amount),
    currency,
    previousAmount: toFiniteNumber(value.previousAmount),
  }
}

function sanitizeAdSummary(value: unknown): AdSummary | null {
  if (!isRecord(value)) return null
  const id = toFiniteNumber(value.id)
  if (id === null) return null
  if (typeof value.title !== 'string') return null
  const price = sanitizePrice(value.price)
  if (!price) return null

  const images: AdImageSet[] = []
  if (Array.isArray(value.images)) {
    for (const rawImage of value.images) {
      if (images.length >= 12) break
      if (!isRecord(rawImage)) continue
      if (typeof rawImage.small !== 'string' || typeof rawImage.big !== 'string') continue
      images.push({ small: rawImage.small, big: rawImage.big })
    }
  }

  const specs: string[] = []
  if (Array.isArray(value.specs)) {
    for (const rawSpec of value.specs) {
      if (specs.length >= 40) break
      if (typeof rawSpec === 'string') specs.push(rawSpec)
    }
  }

  const badgesRaw = isRecord(value.badges) ? value.badges : {}
  const badges: AdBadges = {
    promoted: badgesRaw.promoted === true,
    highlighted: badgesRaw.highlighted === true,
    company: badgesRaw.company === true,
    isNew: badgesRaw.isNew === true,
    urgent: badgesRaw.urgent === true,
  }

  const imageCountRaw = toFiniteNumber(value.imageCount)
  const ad: AdSummary = {
    id,
    title: value.title,
    price,
    imageUrl: typeof value.imageUrl === 'string' ? value.imageUrl : null,
    imageCount: imageCountRaw !== null && imageCountRaw >= 0 ? Math.trunc(imageCountRaw) : 0,
    images,
    cityId: toFiniteNumber(value.cityId),
    cityName: typeof value.cityName === 'string' ? value.cityName : null,
    categoryId: toFiniteNumber(value.categoryId),
    categoryName: typeof value.categoryName === 'string' ? value.categoryName : null,
    publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : null,
    dateLabel: typeof value.dateLabel === 'string' ? value.dateLabel : null,
    specs,
    badges,
  }
  return applyPricePlausibility(ad, {
    categoryId: ad.categoryId,
    categoryName: ad.categoryName,
  })
}

function sanitizeTimestamp(value: unknown): string {
  return typeof value === 'string' && value ? value.slice(0, MAX_TIMESTAMP_LENGTH) : EPOCH_ISO
}

function sanitizeId(value: unknown, fallbackKey: string): string {
  const raw = typeof value === 'string' && value.trim() ? value : fallbackKey
  return raw.trim().slice(0, MAX_ID_LENGTH)
}

export function sanitizeLocalData(input: unknown): LocalData {
  const data = emptyLocalData()
  if (!isRecord(input)) return data

  const collectionsInput = input.collections
  if (isRecord(collectionsInput)) {
    let count = 0
    for (const [key, rawCollection] of Object.entries(collectionsInput)) {
      if (count >= MAX_COLLECTIONS) break
      if (!isRecord(rawCollection)) continue
      const id = sanitizeId(rawCollection.id, key)
      if (!id || Object.hasOwn(data.collections, id)) continue
      const name =
        typeof rawCollection.name === 'string'
          ? rawCollection.name.trim().slice(0, MAX_COLLECTION_NAME_LENGTH)
          : ''
      if (!name) continue
      data.collections[id] = { id, name, createdAt: sanitizeTimestamp(rawCollection.createdAt) }
      count += 1
    }
  }

  const savedAdsInput = input.savedAds
  if (isRecord(savedAdsInput)) {
    let count = 0
    for (const rawSaved of Object.values(savedAdsInput)) {
      if (count >= MAX_SAVED_ADS) break
      if (!isRecord(rawSaved)) continue
      const ad = sanitizeAdSummary(rawSaved.ad)
      if (!ad) continue
      const key = String(ad.id)
      if (Object.hasOwn(data.savedAds, key)) continue
      const note = typeof rawSaved.note === 'string' ? normalizeNote(rawSaved.note) : ''
      const collectionIds: string[] = []
      if (Array.isArray(rawSaved.collectionIds)) {
        for (const rawId of rawSaved.collectionIds) {
          if (typeof rawId !== 'string') continue
          if (!Object.hasOwn(data.collections, rawId)) continue
          if (collectionIds.includes(rawId)) continue
          collectionIds.push(rawId)
        }
      }
      data.savedAds[key] = {
        ad,
        note,
        collectionIds,
        savedAt: sanitizeTimestamp(rawSaved.savedAt),
      }
      count += 1
    }
  }

  const savedSearchesInput = input.savedSearches
  if (isRecord(savedSearchesInput)) {
    // Saved searches are deduped by canonical search key, keeping the newest
    // entry (greatest createdAt; ties keep the first/existing entry).
    const idBySearchKey = new Map<string, string>()
    for (const [key, rawSearch] of Object.entries(savedSearchesInput)) {
      if (!isRecord(rawSearch)) continue
      const id = sanitizeId(rawSearch.id, key)
      if (!id || Object.hasOwn(data.savedSearches, id)) continue
      const canonical = isRecord(rawSearch.search)
        ? canonicalizeRawSearch(rawSearch.search)
        : finalizeSearch({})
      const label = normalizeLabel(
        typeof rawSearch.label === 'string' ? rawSearch.label : '',
        canonical.search,
      )
      const entry = {
        id,
        label,
        search: canonical.search,
        createdAt: sanitizeTimestamp(rawSearch.createdAt),
      }
      const existingId = idBySearchKey.get(canonical.key)
      if (existingId !== undefined) {
        const existing = data.savedSearches[existingId]
        if (existing && entry.createdAt > existing.createdAt) {
          delete data.savedSearches[existingId]
          data.savedSearches[id] = entry
          idBySearchKey.set(canonical.key, id)
        }
        continue
      }
      if (idBySearchKey.size >= MAX_SAVED_SEARCHES) break
      data.savedSearches[id] = entry
      idBySearchKey.set(canonical.key, id)
    }
  }

  if (Array.isArray(input.compare)) {
    for (const rawEntry of input.compare) {
      if (data.compare.length >= MAX_COMPARE) break
      if (!isRecord(rawEntry)) continue
      const ad = sanitizeAdSummary(rawEntry.ad)
      if (!ad) continue
      if (data.compare.some((entry) => entry.id === ad.id)) continue
      data.compare.push({ id: ad.id, ad, addedAt: sanitizeTimestamp(rawEntry.addedAt) })
    }
  }

  if (Array.isArray(input.recentSearches)) {
    const seenKeys = new Set<string>()
    const seenIds = new Set<string>()
    for (const rawEntry of input.recentSearches) {
      if (data.recentSearches.length >= MAX_RECENT_SEARCHES) break
      if (!isRecord(rawEntry)) continue
      const id = typeof rawEntry.id === 'string' ? rawEntry.id.trim().slice(0, MAX_ID_LENGTH) : ''
      if (!id || seenIds.has(id)) continue
      const canonical = isRecord(rawEntry.search)
        ? canonicalizeRawSearch(rawEntry.search)
        : finalizeSearch({})
      if (seenKeys.has(canonical.key)) continue
      const label = normalizeLabel(
        typeof rawEntry.label === 'string' ? rawEntry.label : '',
        canonical.search,
      )
      seenIds.add(id)
      seenKeys.add(canonical.key)
      data.recentSearches.push({
        id,
        label,
        search: canonical.search,
        searchedAt: sanitizeTimestamp(rawEntry.searchedAt),
      })
    }
  }

  if (Array.isArray(input.recentlyViewed)) {
    const seenAdIds = new Set<number>()
    for (const rawEntry of input.recentlyViewed) {
      if (data.recentlyViewed.length >= MAX_RECENTLY_VIEWED) break
      if (!isRecord(rawEntry)) continue
      const ad = sanitizeAdSummary(rawEntry.ad)
      if (!ad || seenAdIds.has(ad.id)) continue
      seenAdIds.add(ad.id)
      const viewedAt = toFiniteNumber(rawEntry.viewedAt)
      data.recentlyViewed.push({
        ad,
        viewedAt: viewedAt !== null && viewedAt >= 0 ? viewedAt : 0,
      })
    }
  }

  // Additive fields: older payloads simply get the defaults.
  if (input.displayCurrency === 'MKD') data.displayCurrency = 'MKD'
  if (
    typeof input.linkedAccountId === 'number' &&
    Number.isSafeInteger(input.linkedAccountId) &&
    input.linkedAccountId > 0
  ) {
    data.linkedAccountId = input.linkedAccountId
  }

  // Pending markers only make sense for entries that survived sanitization.
  const pendingAdsInput = input.pendingSavedAds
  if (isRecord(pendingAdsInput)) {
    for (const key of Object.keys(pendingAdsInput)) {
      if (Object.hasOwn(data.savedAds, key)) data.pendingSavedAds[key] = true
    }
  }
  const pendingSearchesInput = input.pendingSavedSearches
  if (isRecord(pendingSearchesInput)) {
    for (const key of Object.keys(pendingSearchesInput)) {
      if (Object.hasOwn(data.savedSearches, key)) data.pendingSavedSearches[key] = true
    }
  }

  const draftsInput = input.drafts
  if (isRecord(draftsInput)) {
    let count = 0
    for (const [rawKey, rawValue] of Object.entries(draftsInput)) {
      if (count >= MAX_DRAFTS) break
      const key = rawKey.trim().slice(0, MAX_DRAFT_KEY_LENGTH)
      if (!key) continue
      const cloned = cloneJsonValue(rawValue)
      if (!cloned.ok) continue
      data.drafts[key] = cloned.value
      count += 1
    }
  }

  return data
}

// ---------------------------------------------------------------------------
// Empty data, server snapshot, module state
// ---------------------------------------------------------------------------

function emptyLocalData(): LocalData {
  return {
    version: STORAGE_VERSION,
    savedAds: {},
    collections: {},
    savedSearches: {},
    compare: [],
    recentSearches: [],
    recentlyViewed: [],
    displayCurrency: 'EUR',
    drafts: {},
    linkedAccountId: null,
    pendingSavedAds: {},
    pendingSavedSearches: {},
  }
}

function freezeSnapshot(data: LocalData, isHydrated: boolean): LocalSnapshot {
  return Object.freeze({ ...data, hydrated: isHydrated })
}

const SERVER_SNAPSHOT: LocalSnapshot = freezeSnapshot(emptyLocalData(), false)

/** Frozen unhydrated snapshot used as the server/hydration snapshot. */
export const EMPTY_LOCAL_SNAPSHOT: LocalSnapshot = SERVER_SNAPSHOT

export function getServerLocalSnapshot(): LocalSnapshot {
  return SERVER_SNAPSHOT
}

type MetaMapName =
  | 'savedAds'
  | 'collections'
  | 'savedSearches'
  | 'drafts'
  | 'pendingSavedAds'
  | 'pendingSavedSearches'
  | 'compare'
  | 'recentSearches'
  | 'recentlyViewed'

const META_MAP_NAMES: readonly MetaMapName[] = [
  'savedAds',
  'collections',
  'savedSearches',
  'drafts',
  'pendingSavedAds',
  'pendingSavedSearches',
  'compare',
  'recentSearches',
  'recentlyViewed',
]

const INITIAL_STAMP = ''

interface StoreMeta {
  fields: Record<string, string>
  maps: Record<MetaMapName, Record<string, string>>
}

const WRITER_ID =
  createId()
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 8) || 'tab'
let stampClock = 0
let lastPersistTimestamp = 0

function emptyStoreMeta(): StoreMeta {
  return {
    fields: {},
    maps: {
      savedAds: {},
      collections: {},
      savedSearches: {},
      drafts: {},
      pendingSavedAds: {},
      pendingSavedSearches: {},
      compare: {},
      recentSearches: {},
      recentlyViewed: {},
    },
  }
}

function cloneStoreMeta(meta: StoreMeta): StoreMeta {
  const maps = {} as Record<MetaMapName, Record<string, string>>
  for (const name of META_MAP_NAMES) {
    maps[name] = { ...meta.maps[name] }
  }
  return { fields: { ...meta.fields }, maps }
}

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  if (typeof a !== typeof b) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, index) => jsonEqual(value, b[index]))
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const aRecord = a as Record<string, unknown>
    const bRecord = b as Record<string, unknown>
    const aKeys = Object.keys(aRecord)
    const bKeys = Object.keys(bRecord)
    if (aKeys.length !== bKeys.length) return false
    return aKeys.every(
      (key) => Object.hasOwn(bRecord, key) && jsonEqual(aRecord[key], bRecord[key]),
    )
  }
  return false
}

function parseStampTime(stamp: string): number {
  if (!stamp) return 0
  const index = stamp.indexOf(':')
  if (index <= 0) return 0
  const value = Number(stamp.slice(0, index))
  return Number.isFinite(value) ? value : 0
}

function compareStamps(a: string, b: string): number {
  if (a === b) return 0
  const timeA = parseStampTime(a)
  const timeB = parseStampTime(b)
  if (timeA !== timeB) return timeA > timeB ? 1 : -1
  return a > b ? 1 : -1
}

function nextStamp(): string {
  stampClock = Math.max(Date.now(), stampClock + 1)
  return `${stampClock}:${WRITER_ID}`
}

function absorbMetaClock(metaToAbsorb: StoreMeta): void {
  let max = stampClock
  for (const name of META_MAP_NAMES) {
    for (const value of Object.values(metaToAbsorb.maps[name])) {
      const time = parseStampTime(value)
      if (time > max) max = time
    }
  }
  for (const value of Object.values(metaToAbsorb.fields)) {
    const time = parseStampTime(value)
    if (time > max) max = time
  }
  stampClock = max
}

function sanitizeStampRecord(input: unknown, limit: number): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isRecord(input)) return out
  let count = 0
  for (const [rawKey, rawStamp] of Object.entries(input)) {
    if (count >= limit) break
    if (typeof rawStamp !== 'string' || !rawStamp) continue
    const key = rawKey.slice(0, MAX_META_KEY_LENGTH)
    if (!key) continue
    out[key] = rawStamp.slice(0, MAX_META_STAMP_LENGTH)
    count += 1
  }
  return out
}

function sanitizeStoreMeta(input: unknown): StoreMeta {
  const out = emptyStoreMeta()
  if (!isRecord(input)) return out
  if (isRecord(input.fields)) out.fields = sanitizeStampRecord(input.fields, 8)
  if (isRecord(input.maps)) {
    for (const name of META_MAP_NAMES) {
      out.maps[name] = sanitizeStampRecord(input.maps[name], MAX_META_KEYS_PER_MAP)
    }
  }
  return out
}

function arrayToKeyedMap<T>(entries: readonly T[], keyOf: (entry: T) => string): Record<string, T> {
  const out: Record<string, T> = {}
  for (const entry of entries) {
    const key = keyOf(entry)
    if (!Object.hasOwn(out, key)) out[key] = entry
  }
  return out
}

function dataMapFor(name: MetaMapName, data: LocalData): Record<string, unknown> {
  switch (name) {
    case 'savedAds':
      return data.savedAds
    case 'collections':
      return data.collections
    case 'savedSearches':
      return data.savedSearches
    case 'drafts':
      return data.drafts
    case 'pendingSavedAds':
      return data.pendingSavedAds
    case 'pendingSavedSearches':
      return data.pendingSavedSearches
    case 'compare':
      return arrayToKeyedMap(data.compare, (entry) => String(entry.id))
    case 'recentSearches':
      return arrayToKeyedMap(data.recentSearches, (entry) => searchKeyOf(entry.search))
    case 'recentlyViewed':
      return arrayToKeyedMap(data.recentlyViewed, (entry) => String(entry.ad.id))
    default:
      return {}
  }
}

const META_FIELD_NAMES = ['displayCurrency', 'linkedAccountId'] as const

function bumpMetaForDiff(baseMeta: StoreMeta, prev: LocalData, next: LocalData): StoreMeta {
  let fields: Record<string, string> | null = null
  const changedMaps: Partial<Record<MetaMapName, Record<string, string>>> = {}
  for (const field of META_FIELD_NAMES) {
    if (jsonEqual(prev[field], next[field])) continue
    fields ??= { ...baseMeta.fields }
    fields[field] = nextStamp()
  }
  for (const name of META_MAP_NAMES) {
    const prevMap = dataMapFor(name, prev)
    const nextMap = dataMapFor(name, next)
    const keys = new Set([...Object.keys(prevMap), ...Object.keys(nextMap)])
    let editable: Record<string, string> | null = null
    for (const key of keys) {
      const hasPrev = Object.hasOwn(prevMap, key)
      const hasNext = Object.hasOwn(nextMap, key)
      if (hasPrev && hasNext && jsonEqual(prevMap[key], nextMap[key])) continue
      editable ??= { ...baseMeta.maps[name] }
      editable[key] = nextStamp()
    }
    if (editable) changedMaps[name] = editable
  }
  if (fields === null && Object.keys(changedMaps).length === 0) return baseMeta
  const maps = { ...baseMeta.maps }
  for (const name of META_MAP_NAMES) {
    const changed = changedMaps[name]
    if (changed) maps[name] = changed
  }
  return { fields: fields ?? baseMeta.fields, maps }
}

function createForceMeta(
  localMeta: StoreMeta,
  remoteData: LocalData,
  localData: LocalData,
): StoreMeta {
  const out = cloneStoreMeta(localMeta)
  for (const field of META_FIELD_NAMES) {
    out.fields[field] = nextStamp()
  }
  for (const name of META_MAP_NAMES) {
    const localMap = dataMapFor(name, localData)
    const remoteMap = dataMapFor(name, remoteData)
    const target = out.maps[name]
    for (const key of Object.keys(localMap)) {
      target[key] = nextStamp()
    }
    for (const key of Object.keys(remoteMap)) {
      if (!Object.hasOwn(localMap, key)) target[key] = nextStamp()
    }
  }
  return out
}

function pruneMeta(metaToPrune: StoreMeta, data: LocalData, now: number): StoreMeta {
  const out = emptyStoreMeta()
  out.fields = { ...metaToPrune.fields }
  let changed = false
  for (const name of META_MAP_NAMES) {
    const dataMap = dataMapFor(name, data)
    const source = metaToPrune.maps[name]
    const live: [string, string][] = []
    const tombstones: [string, string][] = []
    for (const [key, stamp] of Object.entries(source)) {
      if (Object.hasOwn(dataMap, key)) {
        live.push([key, stamp])
        continue
      }
      const time = parseStampTime(stamp)
      if (time > 0 && now - time > MAX_TOMBSTONE_AGE_MS) {
        changed = true
        continue
      }
      tombstones.push([key, stamp])
    }
    tombstones.sort((a, b) => compareStamps(b[1], a[1]))
    const keptTombstones = tombstones.slice(0, MAX_TOMBSTONES_PER_MAP)
    if (keptTombstones.length !== tombstones.length) changed = true
    const nextMap: Record<string, string> = {}
    for (const [key, stamp] of [...live, ...keptTombstones]) {
      nextMap[key] = stamp
    }
    const sourceKeys = Object.keys(source)
    const nextKeys = Object.keys(nextMap)
    if (
      sourceKeys.length !== nextKeys.length ||
      nextKeys.some((key) => !Object.hasOwn(source, key) || source[key] !== nextMap[key])
    ) {
      changed = true
    }
    out.maps[name] = nextMap
  }
  return changed ? out : metaToPrune
}

function metaRecordToString(record: Record<string, string>): string {
  const keys = Object.keys(record).toSorted()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(record[key])}`).join(',')}}`
}

function canonicalMetaSignature(metaToSign: StoreMeta): string {
  const fields = metaRecordToString(metaToSign.fields)
  const maps = META_MAP_NAMES.map(
    (name) => `${name}:${metaRecordToString(metaToSign.maps[name])}`,
  ).join(',')
  return `${fields}|${maps}`
}

interface MergedKeyChoice {
  present: boolean
  value: unknown
  stamp: string | null
}

function chooseMergedKey(
  localMap: Record<string, unknown>,
  remoteMap: Record<string, unknown>,
  localMetaMap: Record<string, string>,
  remoteMetaMap: Record<string, string>,
  key: string,
): MergedKeyChoice | null {
  const localPresent = Object.hasOwn(localMap, key)
  const remotePresent = Object.hasOwn(remoteMap, key)
  const localMetaRaw = localMetaMap[key]
  const remoteMetaRaw = remoteMetaMap[key]
  const localStamp = localMetaRaw ?? (localPresent ? INITIAL_STAMP : null)
  const remoteStamp = remoteMetaRaw ?? (remotePresent ? INITIAL_STAMP : null)
  if (localStamp === null && remoteStamp === null) return null
  let useLocal: boolean
  if (localStamp === null) {
    useLocal = false
  } else if (remoteStamp === null) {
    useLocal = true
  } else {
    const cmp = compareStamps(localStamp, remoteStamp)
    if (cmp > 0) {
      useLocal = true
    } else if (cmp < 0) {
      useLocal = false
    } else if (localPresent !== remotePresent) {
      useLocal = localPresent
    } else {
      useLocal = true
    }
  }
  const present = useLocal ? localPresent : remotePresent
  const value = useLocal ? localMap[key] : remoteMap[key]
  const rawStamp = useLocal ? localMetaRaw : remoteMetaRaw
  return {
    present,
    value,
    stamp: rawStamp === undefined || rawStamp === INITIAL_STAMP ? null : rawStamp,
  }
}

function mergeMetaMap(
  name: MetaMapName,
  localData: LocalData,
  remoteData: LocalData,
  localMeta: StoreMeta,
  remoteMeta: StoreMeta,
  outValues: Record<string, unknown>,
  outStamps: Record<string, string>,
): void {
  const localMap = dataMapFor(name, localData)
  const remoteMap = dataMapFor(name, remoteData)
  const localMetaMap = localMeta.maps[name]
  const remoteMetaMap = remoteMeta.maps[name]
  const keys = new Set([
    ...Object.keys(localMap),
    ...Object.keys(remoteMap),
    ...Object.keys(localMetaMap),
    ...Object.keys(remoteMetaMap),
  ])
  for (const key of keys) {
    const chosen = chooseMergedKey(localMap, remoteMap, localMetaMap, remoteMetaMap, key)
    if (!chosen) continue
    if (chosen.present) outValues[key] = chosen.value
    if (chosen.stamp !== null) outStamps[key] = chosen.stamp
  }
}

function mergeScalarField<T>(
  localValue: T,
  remoteValue: T,
  localStamp: string,
  remoteStamp: string,
  outMeta: StoreMeta,
  field: string,
): T {
  const cmp = compareStamps(localStamp, remoteStamp)
  const useLocal = cmp >= 0
  const winnerStamp = useLocal ? localStamp : remoteStamp
  if (winnerStamp) outMeta.fields[field] = winnerStamp
  return useLocal ? localValue : remoteValue
}

function orderMergedEntries(
  localEntries: readonly unknown[],
  remoteEntries: readonly unknown[],
  entriesMap: Record<string, unknown>,
  keyOf: (entry: unknown) => string,
): unknown[] {
  const ordered: unknown[] = []
  const seen = new Set<string>()
  for (const entry of [...localEntries, ...remoteEntries]) {
    const key = keyOf(entry)
    if (seen.has(key) || !Object.hasOwn(entriesMap, key)) continue
    seen.add(key)
    ordered.push(entriesMap[key])
  }
  for (const [key, value] of Object.entries(entriesMap)) {
    if (seen.has(key)) continue
    seen.add(key)
    ordered.push(value)
  }
  return ordered
}

function mergeWithMeta(
  localData: LocalData,
  localMeta: StoreMeta,
  remoteData: LocalData,
  remoteMeta: StoreMeta,
): { data: LocalData; meta: StoreMeta } {
  absorbMetaClock(localMeta)
  absorbMetaClock(remoteMeta)
  const outMeta = emptyStoreMeta()
  const displayCurrency = mergeScalarField(
    localData.displayCurrency,
    remoteData.displayCurrency,
    localMeta.fields.displayCurrency ?? INITIAL_STAMP,
    remoteMeta.fields.displayCurrency ?? INITIAL_STAMP,
    outMeta,
    'displayCurrency',
  )
  const linkedAccountId = mergeScalarField(
    localData.linkedAccountId,
    remoteData.linkedAccountId,
    localMeta.fields.linkedAccountId ?? INITIAL_STAMP,
    remoteMeta.fields.linkedAccountId ?? INITIAL_STAMP,
    outMeta,
    'linkedAccountId',
  )
  const mapValues = {} as Record<MetaMapName, Record<string, unknown>>
  for (const name of META_MAP_NAMES) {
    mapValues[name] = {}
    mergeMetaMap(
      name,
      localData,
      remoteData,
      localMeta,
      remoteMeta,
      mapValues[name],
      outMeta.maps[name],
    )
  }
  const compare = orderMergedEntries(
    localData.compare,
    remoteData.compare,
    mapValues.compare,
    (entry) => String((entry as CompareEntry).id),
  ) as CompareEntry[]
  const recentSearches = (
    orderMergedEntries(
      localData.recentSearches,
      remoteData.recentSearches,
      mapValues.recentSearches,
      (entry) => searchKeyOf((entry as RecentSearch).search),
    ) as RecentSearch[]
  ).toSorted((a, b) => {
    if (a.searchedAt === b.searchedAt) return 0
    return a.searchedAt < b.searchedAt ? 1 : -1
  })
  const recentlyViewed = (
    orderMergedEntries(
      localData.recentlyViewed,
      remoteData.recentlyViewed,
      mapValues.recentlyViewed,
      (entry) => String((entry as RecentlyViewedAd).ad.id),
    ) as RecentlyViewedAd[]
  ).toSorted((a, b) => b.viewedAt - a.viewedAt)
  const data = sanitizeLocalData({
    version: STORAGE_VERSION,
    savedAds: mapValues.savedAds,
    collections: mapValues.collections,
    savedSearches: mapValues.savedSearches,
    compare,
    recentSearches,
    recentlyViewed,
    displayCurrency,
    drafts: mapValues.drafts,
    linkedAccountId,
    pendingSavedAds: mapValues.pendingSavedAds,
    pendingSavedSearches: mapValues.pendingSavedSearches,
  })
  return { data, meta: pruneMeta(outMeta, data, Date.now()) }
}

function pruneEphemeralLocalData(data: LocalData): LocalData | null {
  if (
    data.recentlyViewed.length === 0 &&
    data.recentSearches.length === 0 &&
    data.compare.length === 0
  ) {
    return null
  }
  return sanitizeLocalData({
    ...data,
    recentlyViewed: [],
    recentSearches: [],
    compare: [],
  })
}

let state: LocalData = emptyLocalData()
let meta: StoreMeta = emptyStoreMeta()
let hydrated = false
let dirtyBeforeHydration = false
let clearedBeforeHydration = false
let currencyChangedBeforeHydration = false
let linkedAccountChangedBeforeHydration = false
let savedRevision = 0
let savedOwnershipEpoch = 0
let changeRevision = 0
let persistedRevision = 0
let forceWriteEpoch = 0
let persistedForceWriteEpoch = 0
let snapshot: LocalSnapshot = SERVER_SNAPSHOT
const listeners = new Set<() => void>()
const resetListeners = new Set<() => void>()
const persistenceListeners = new Set<() => void>()

const IDLE_PERSISTENCE_SNAPSHOT: LocalPersistenceSnapshot = Object.freeze({
  status: 'idle',
  pending: false,
  error: null,
  errorCode: null,
  backend: null,
  revision: 0,
})
let persistenceSnapshot: LocalPersistenceSnapshot = IDLE_PERSISTENCE_SNAPSHOT

/**
 * Ownership tokens invalidate in-flight background syncs after logout,
 * account switches, clears or storage imports. Epoch bumps are in-memory and
 * independent of cross-tab reloads.
 */
export interface SavedOwnershipToken {
  epoch: number
  linkedAccountId: number | null
}

export function getSavedOwnershipToken(): SavedOwnershipToken {
  return { epoch: savedOwnershipEpoch, linkedAccountId: state.linkedAccountId }
}

export function isSavedOwnershipCurrent(token: SavedOwnershipToken): boolean {
  return token.epoch === savedOwnershipEpoch && token.linkedAccountId === state.linkedAccountId
}

export function registerLocalStoreResetListener(listener: () => void): () => void {
  resetListeners.add(listener)
  return () => {
    resetListeners.delete(listener)
  }
}

export function getLocalSnapshot(): LocalSnapshot {
  return snapshot
}

/** Monotonic revision for saved ads/searches; background sync aborts stale applies. */
export function getLocalSavedRevision(): number {
  return savedRevision
}

export function subscribeLocalStore(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getServerLocalPersistenceSnapshot(): LocalPersistenceSnapshot {
  return IDLE_PERSISTENCE_SNAPSHOT
}

export function getLocalPersistenceSnapshot(): LocalPersistenceSnapshot {
  return persistenceSnapshot
}

export function subscribeLocalPersistence(listener: () => void): () => void {
  persistenceListeners.add(listener)
  return () => {
    persistenceListeners.delete(listener)
  }
}

function setPersistenceSnapshot(next: LocalPersistenceSnapshot, force = false): void {
  if (
    !force &&
    persistenceSnapshot.status === next.status &&
    persistenceSnapshot.pending === next.pending &&
    persistenceSnapshot.error === next.error &&
    persistenceSnapshot.errorCode === next.errorCode &&
    persistenceSnapshot.backend === next.backend &&
    persistenceSnapshot.revision === next.revision
  ) {
    return
  }
  persistenceSnapshot = Object.freeze({ ...next })
  for (const listener of Array.from(persistenceListeners)) {
    try {
      listener()
    } catch {
      // A failing listener must not prevent the remaining listeners from running.
    }
  }
}

function notifyListeners(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener()
    } catch {
      // A failing listener must not prevent the remaining listeners from running.
    }
  }
}

function commit(next: LocalData): void {
  const nextMeta = bumpMetaForDiff(meta, state, next)
  if (next.savedAds !== state.savedAds || next.savedSearches !== state.savedSearches) {
    savedRevision += 1
  }
  if (next.linkedAccountId !== state.linkedAccountId) {
    savedOwnershipEpoch += 1
  }
  state = next
  meta = nextMeta
  snapshot = freezeSnapshot(next, hydrated)
  if (!hydrated) dirtyBeforeHydration = true
  changeRevision += 1
  notifyListeners()
  schedulePersist()
}

// ---------------------------------------------------------------------------
// Storage backends
// ---------------------------------------------------------------------------

type DurableBackendKind = 'indexeddb' | 'localStorage'

interface StoreBackend {
  kind: DurableBackendKind
  read: () => Promise<string | null>
  write: (raw: string) => Promise<void>
}

function getLocalStorageObject(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function createLocalStorageBackend(storage: Storage): StoreBackend {
  return {
    kind: 'localStorage',
    read: () => {
      try {
        return Promise.resolve(storage.getItem(STORAGE_KEY))
      } catch {
        return Promise.resolve(null)
      }
    },
    write: (raw: string) =>
      new Promise<void>((resolve, reject) => {
        try {
          storage.setItem(STORAGE_KEY, raw)
          resolve()
        } catch (error) {
          reject(
            error instanceof Error
              ? error
              : (() => {
                  const wrapped = new Error('localStorage write failed') as Error & {
                    name: string
                    code?: number
                  }
                  if (isRecord(error)) {
                    if (typeof error.name === 'string') wrapped.name = error.name
                    const code = toFiniteNumber(error.code)
                    if (code !== null) wrapped.code = code
                  }
                  return wrapped
                })(),
          )
        }
      }),
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (db: IDBDatabase | null) => {
      if (settled) return
      settled = true
      resolve(db)
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.addEventListener('upgradeneeded', () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      })
      request.addEventListener('success', () => {
        finish(request.result)
      })
      request.addEventListener('error', () => {
        finish(null)
      })
      request.addEventListener('blocked', () => {
        finish(null)
      })
    } catch {
      finish(null)
    }
  })
}

function createIdbBackend(db: IDBDatabase): StoreBackend {
  return {
    kind: 'indexeddb',
    read: () =>
      new Promise<string | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly')
          const request = tx.objectStore(STORE_NAME).get(STORE_KEY)
          request.addEventListener('success', () => {
            const value: unknown = request.result
            resolve(typeof value === 'string' ? value : null)
          })
          request.addEventListener('error', () => {
            resolve(null)
          })
          tx.addEventListener('error', () => {
            resolve(null)
          })
          tx.addEventListener('abort', () => {
            resolve(null)
          })
        } catch {
          resolve(null)
        }
      }),
    write: (raw: string) =>
      new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          tx.objectStore(STORE_NAME).put(raw, STORE_KEY)
          tx.addEventListener('complete', () => {
            resolve()
          })
          tx.addEventListener('error', () => {
            reject(new Error('IndexedDB write failed'))
          })
          tx.addEventListener('abort', () => {
            reject(new Error('IndexedDB write aborted'))
          })
        } catch (error) {
          reject(error instanceof Error ? error : new Error('IndexedDB write failed'))
        }
      }),
  }
}

let cachedIdbBackend: StoreBackend | null = null
let idbOpenPromise: Promise<StoreBackend | null> | null = null

async function getIdbBackend(): Promise<StoreBackend | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return null
  if (cachedIdbBackend) return cachedIdbBackend
  if (!idbOpenPromise) {
    idbOpenPromise = openIdb()
      .then((db) => {
        if (!db) return null
        const backend = createIdbBackend(db)
        cachedIdbBackend = backend
        return backend
      })
      .catch(() => null)
      .finally(() => {
        idbOpenPromise = null
      })
  }
  return idbOpenPromise
}

function isQuotaError(error: unknown): boolean {
  if (typeof error === 'string') return /quota|storage.*full/i.test(error)
  if (typeof error !== 'object' || error === null) return false
  const record = error as { name?: unknown; code?: unknown; message?: unknown }
  if (
    record.name === 'QuotaExceededError' ||
    record.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    record.code === 22 ||
    record.code === 1014
  ) {
    return true
  }
  return typeof record.message === 'string' && /quota|storage.*full/i.test(record.message)
}

interface StoredCandidate {
  kind: DurableBackendKind
  data: LocalData
  meta: StoreMeta
  updatedAt: number | null
}

interface ParsedStoredPayload {
  data: LocalData
  meta: StoreMeta
  updatedAt: number | null
}

function parseStoredPayload(raw: string): ParsedStoredPayload | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const metaRaw = parsed[PERSIST_META_KEY]
    let updatedAt: number | null = null
    let storeMeta = emptyStoreMeta()
    if (isRecord(metaRaw)) {
      const rawAt = toFiniteNumber(metaRaw.at)
      if (rawAt !== null && rawAt >= 0) updatedAt = rawAt
      storeMeta = sanitizeStoreMeta(metaRaw.meta)
    }
    return { data: sanitizeLocalData(parsed), meta: storeMeta, updatedAt }
  } catch {
    return null
  }
}

function serializeStoredPayload(data: LocalData, storeMeta: StoreMeta, at: number): string | null {
  try {
    return JSON.stringify({
      ...data,
      [PERSIST_META_KEY]: { at, writer: WRITER_ID, meta: storeMeta },
    })
  } catch {
    return null
  }
}

function compareCandidatesForLatest(a: StoredCandidate, b: StoredCandidate): number {
  const aAt = a.updatedAt ?? Number.NEGATIVE_INFINITY
  const bAt = b.updatedAt ?? Number.NEGATIVE_INFINITY
  if (aAt !== bAt) return aAt > bAt ? 1 : -1
  if (a.kind === b.kind) return 0
  return a.kind === 'indexeddb' ? 1 : -1
}

interface LatestDurableSource {
  chosen: StoredCandidate | null
  maxUpdatedAt: number
  idbBackend: StoreBackend | null
}

async function readLatestDurableSource(): Promise<LatestDurableSource> {
  const candidates: StoredCandidate[] = []
  let idbBackend: StoreBackend | null = null
  try {
    idbBackend = await getIdbBackend()
  } catch {
    idbBackend = null
  }
  if (idbBackend) {
    let raw: string | null = null
    try {
      raw = await idbBackend.read()
    } catch {
      raw = null
    }
    if (raw !== null) {
      const parsed = parseStoredPayload(raw)
      if (parsed) {
        candidates.push({
          kind: 'indexeddb',
          data: parsed.data,
          meta: parsed.meta,
          updatedAt: parsed.updatedAt,
        })
      }
    }
  }
  const storage = getLocalStorageObject()
  if (storage) {
    let raw: string | null = null
    try {
      raw = storage.getItem(STORAGE_KEY)
    } catch {
      raw = null
    }
    if (raw !== null) {
      const parsed = parseStoredPayload(raw)
      if (parsed) {
        candidates.push({
          kind: 'localStorage',
          data: parsed.data,
          meta: parsed.meta,
          updatedAt: parsed.updatedAt,
        })
      }
    }
  }
  let maxUpdatedAt = 0
  for (const candidate of candidates) {
    absorbMetaClock(candidate.meta)
    if (candidate.updatedAt !== null) maxUpdatedAt = Math.max(maxUpdatedAt, candidate.updatedAt)
  }
  if (maxUpdatedAt > 0) lastPersistTimestamp = Math.max(lastPersistTimestamp, maxUpdatedAt)
  let chosen: StoredCandidate | null = null
  for (const candidate of candidates) {
    if (!chosen || compareCandidatesForLatest(candidate, chosen) > 0) chosen = candidate
  }
  return { chosen, maxUpdatedAt, idbBackend }
}

function nextPersistTimestamp(maxObserved: number): number {
  const next = Math.max(Date.now(), lastPersistTimestamp + 1, maxObserved + 1)
  lastPersistTimestamp = next
  return next
}

type DurableWriteResult =
  | { ok: true; kind: DurableBackendKind }
  | { ok: false; errors: unknown[]; attempted: number }

async function writeDurable(raw: string): Promise<DurableWriteResult> {
  const errors: unknown[] = []
  let attempted = 0
  const idbBackend = await getIdbBackend()
  if (idbBackend) {
    attempted += 1
    try {
      await idbBackend.write(raw)
      return { ok: true, kind: 'indexeddb' }
    } catch (error) {
      errors.push(error)
    }
  }
  const storage = getLocalStorageObject()
  if (storage) {
    attempted += 1
    try {
      await createLocalStorageBackend(storage).write(raw)
      return { ok: true, kind: 'localStorage' }
    } catch (error) {
      errors.push(error)
    }
  }
  return { ok: false, errors, attempted }
}

// ---------------------------------------------------------------------------
// Persistence, broadcast, cross-tab reload
// ---------------------------------------------------------------------------

let channel: BroadcastChannel | null = null
let listenersAttached = false
let writeQueue: Promise<void> = Promise.resolve()
let queuedPersistTasks = 0

function broadcastChange(): void {
  if (!channel) return
  try {
    // BroadcastChannel.postMessage takes no targetOrigin; the unicorn rule targets window.postMessage.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel.postMessage({ type: 'changed' })
  } catch {
    // Cross-tab notification is best effort.
  }
}

interface PersistOutcome {
  ok: boolean
  backend: DurableBackendKind | null
  error: string | null
  errorCode: LocalPersistenceErrorCode | null
  revision: number
}

function failureOutcome(
  result: { errors: unknown[]; attempted: number },
  revision: number,
): PersistOutcome {
  if (result.attempted === 0) {
    return {
      ok: false,
      backend: null,
      error: 'Local storage is unavailable',
      errorCode: 'unavailable',
      revision,
    }
  }
  if (result.errors.some(isQuotaError)) {
    return {
      ok: false,
      backend: null,
      error: 'Local storage quota exceeded',
      errorCode: 'quota',
      revision,
    }
  }
  return {
    ok: false,
    backend: null,
    error: 'Could not save local changes',
    errorCode: 'write-failed',
    revision,
  }
}

function replaceLocalState(nextData: LocalData, nextMeta: StoreMeta): void {
  meta = nextMeta
  if (jsonEqual(nextData, state)) return
  const previous = state
  const savedChanged =
    !jsonEqual(nextData.savedAds, previous.savedAds) ||
    !jsonEqual(nextData.savedSearches, previous.savedSearches) ||
    !jsonEqual(nextData.pendingSavedAds, previous.pendingSavedAds) ||
    !jsonEqual(nextData.pendingSavedSearches, previous.pendingSavedSearches)
  if (savedChanged) savedRevision += 1
  if (nextData.linkedAccountId !== previous.linkedAccountId) {
    savedOwnershipEpoch += 1
  }
  state = nextData
  snapshot = freezeSnapshot(state, hydrated)
  notifyListeners()
}

async function persistCurrentState(): Promise<PersistOutcome> {
  if (typeof window === 'undefined') {
    return {
      ok: true,
      backend: null,
      error: null,
      errorCode: null,
      revision: changeRevision,
    }
  }
  await ensureLocalStoreHydrated()
  let source: LatestDurableSource
  try {
    source = await readLatestDurableSource()
  } catch {
    source = { chosen: null, maxUpdatedAt: 0, idbBackend: null }
  }
  // Re-evaluate forced resets after the async read so a clear/import made
  // while reading is never merged with stale remote entries.
  const forceEpochForTask = forceWriteEpoch
  const isForce = forceEpochForTask > persistedForceWriteEpoch
  const localData = state
  const localMeta = meta
  const revisionTarget = changeRevision
  const remoteData = source.chosen?.data ?? emptyLocalData()
  const remoteMeta = source.chosen?.meta ?? emptyStoreMeta()
  let resultData: LocalData
  let resultMeta: StoreMeta
  if (isForce) {
    resultData = localData
    resultMeta = pruneMeta(
      createForceMeta(localMeta, remoteData, localData),
      resultData,
      Date.now(),
    )
  } else {
    const merged = mergeWithMeta(localData, localMeta, remoteData, remoteMeta)
    resultData = merged.data
    resultMeta = merged.meta
  }
  const usedData = localData
  const usedMeta = localMeta
  let raw = serializeStoredPayload(
    resultData,
    resultMeta,
    nextPersistTimestamp(source.maxUpdatedAt),
  )
  let result =
    raw === null
      ? ({ ok: false, errors: [], attempted: 1 } satisfies DurableWriteResult)
      : await writeDurable(raw)
  if (!result.ok && result.errors.some(isQuotaError)) {
    const pruned = pruneEphemeralLocalData(resultData)
    if (pruned) {
      const prunedMeta = pruneMeta(
        bumpMetaForDiff(resultMeta, resultData, pruned),
        pruned,
        Date.now(),
      )
      const prunedRaw = serializeStoredPayload(
        pruned,
        prunedMeta,
        nextPersistTimestamp(source.maxUpdatedAt),
      )
      const retry =
        prunedRaw === null
          ? ({ ok: false, errors: [], attempted: 1 } satisfies DurableWriteResult)
          : await writeDurable(prunedRaw)
      if (retry.ok) {
        resultData = pruned
        resultMeta = prunedMeta
        result = retry
      } else {
        result = retry.attempted > 0 ? retry : result
      }
    }
  }
  if (!result.ok) {
    return failureOutcome(result, revisionTarget)
  }
  if (isForce) {
    persistedForceWriteEpoch = Math.max(persistedForceWriteEpoch, forceEpochForTask)
  }
  const forceStillPending = forceWriteEpoch > persistedForceWriteEpoch
  if (state === usedData && meta === usedMeta) {
    replaceLocalState(resultData, resultMeta)
  } else if (!forceStillPending) {
    const postMerge = mergeWithMeta(state, meta, resultData, resultMeta)
    replaceLocalState(postMerge.data, postMerge.meta)
  }
  // When a clear/import happened during the write, keep the new local reset
  // and let its queued forced task overwrite storage instead of merging in
  // remote entries that the reset intentionally removed.
  broadcastChange()
  return {
    ok: true,
    backend: result.kind,
    error: null,
    errorCode: null,
    revision: revisionTarget,
  }
}

function runPersistTask(): void {
  queuedPersistTasks += 1
  setPersistenceSnapshot({
    status: 'saving',
    pending: true,
    error: null,
    errorCode: null,
    backend: persistenceSnapshot.backend,
    revision: persistedRevision,
  })
  const task = writeQueue.then(async () => {
    let outcome: PersistOutcome
    try {
      outcome = await persistCurrentState()
    } catch {
      outcome = failureOutcome({ errors: [], attempted: 1 }, changeRevision)
    }
    queuedPersistTasks = Math.max(0, queuedPersistTasks - 1)
    if (outcome.ok) {
      persistedRevision = Math.max(persistedRevision, outcome.revision)
    }
    if (queuedPersistTasks === 0) {
      if (outcome.ok) {
        setPersistenceSnapshot({
          status: 'saved',
          pending: false,
          error: null,
          errorCode: null,
          backend: outcome.backend,
          revision: persistedRevision,
        })
      } else {
        setPersistenceSnapshot({
          status: 'error',
          pending: false,
          error: outcome.error ?? 'Could not save local changes',
          errorCode: outcome.errorCode ?? 'write-failed',
          backend: persistenceSnapshot.backend,
          revision: persistedRevision,
        })
      }
    }
    return undefined
  })
  writeQueue = task.catch(() => {
    // Persistence failures leave the in-memory state intact and are reported in status.
  })
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return
  runPersistTask()
}

/** Resolves once all queued persistence writes have completed. */
export async function flushLocalStoreWrites(): Promise<void> {
  if (typeof window === 'undefined') return
  const pending = writeQueue
  await pending
  if (pending !== writeQueue) await flushLocalStoreWrites()
}

/** Waits for queued writes and returns the resulting persistence status snapshot. */
export async function waitForLocalStorePersistence(): Promise<LocalPersistenceSnapshot> {
  if (typeof window === 'undefined') return persistenceSnapshot
  await flushLocalStoreWrites()
  return persistenceSnapshot
}

/** Retries persisting the current local state and reports whether it succeeded. */
export async function retryLocalStorePersistence(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  schedulePersist()
  await flushLocalStoreWrites()
  return persistenceSnapshot.status === 'saved' && !persistenceSnapshot.pending
}

let remoteReloadInFlight = false
let remoteReloadQueued = false

function requestRemoteReload(): void {
  if (typeof window === 'undefined' || !hydrated) return
  if (remoteReloadInFlight) {
    remoteReloadQueued = true
    return
  }
  remoteReloadInFlight = true
  writeQueue = writeQueue
    .then(() => reloadFromBackend())
    .catch(() => {
      // Remote reload failures keep the in-memory local state.
    })
    .finally(() => {
      remoteReloadInFlight = false
      if (remoteReloadQueued) {
        remoteReloadQueued = false
        requestRemoteReload()
      }
    })
}

async function reloadFromBackend(): Promise<void> {
  if (forceWriteEpoch > persistedForceWriteEpoch) return
  let source: LatestDurableSource
  try {
    source = await readLatestDurableSource()
  } catch {
    return
  }
  if (!hydrated) return
  const remoteData = source.chosen?.data ?? emptyLocalData()
  const remoteMeta = source.chosen?.meta ?? emptyStoreMeta()
  const merged = mergeWithMeta(state, meta, remoteData, remoteMeta)
  const needsWrite =
    !jsonEqual(merged.data, remoteData) ||
    canonicalMetaSignature(merged.meta) !== canonicalMetaSignature(remoteMeta)
  replaceLocalState(merged.data, merged.meta)
  if (needsWrite) schedulePersist()
}

function attachClientListeners(): void {
  if (listenersAttached || typeof window === 'undefined') return
  listenersAttached = true
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const bc = new BroadcastChannel(CHANNEL_NAME)
      bc.addEventListener('message', (event: MessageEvent<unknown>) => {
        const message = event.data
        if (isRecord(message) && message.type === 'changed') requestRemoteReload()
      })
      channel = bc
    } catch {
      channel = null
    }
  }
  try {
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY || event.key === null) requestRemoteReload()
    })
  } catch {
    // Storage events are unavailable in some embedded environments.
  }
}

// ---------------------------------------------------------------------------
// Hydration
// ---------------------------------------------------------------------------

function mergeSavedAds(
  stored: Record<string, SavedAd>,
  local: Record<string, SavedAd>,
): Record<string, SavedAd> {
  const merged: Record<string, SavedAd> = {}
  const keys = new Set([...Object.keys(stored), ...Object.keys(local)])
  for (const key of keys) {
    const storedEntry = stored[key]
    const localEntry = local[key]
    if (!storedEntry) {
      if (localEntry) merged[key] = localEntry
      continue
    }
    if (!localEntry) {
      merged[key] = storedEntry
      continue
    }
    // Pre-hydration save of an already stored ad must not discard stored
    // metadata: keep a non-empty local note, union collections, and keep the
    // original stored savedAt timestamp.
    const collectionIds: string[] = []
    for (const id of [...storedEntry.collectionIds, ...localEntry.collectionIds]) {
      if (!collectionIds.includes(id)) collectionIds.push(id)
    }
    merged[key] = {
      ad: localEntry.ad ?? storedEntry.ad,
      note: localEntry.note || storedEntry.note,
      collectionIds,
      savedAt: storedEntry.savedAt || localEntry.savedAt,
    }
  }
  return merged
}

function mergeLocalData(stored: LocalData, local: LocalData, currencyTouched: boolean): LocalData {
  const compare: CompareEntry[] = []
  const seenCompare = new Set<number>()
  for (const entry of [...local.compare, ...stored.compare]) {
    if (seenCompare.has(entry.id)) continue
    seenCompare.add(entry.id)
    compare.push(entry)
  }

  const recentSearches: RecentSearch[] = []
  const seenRecent = new Set<string>()
  for (const entry of [...local.recentSearches, ...stored.recentSearches]) {
    const key = searchKeyOf(entry.search)
    if (seenRecent.has(key)) continue
    seenRecent.add(key)
    recentSearches.push(entry)
  }

  const recentlyViewed: RecentlyViewedAd[] = []
  const seenViewed = new Set<number>()
  for (const entry of [...local.recentlyViewed, ...stored.recentlyViewed]) {
    if (seenViewed.has(entry.ad.id)) continue
    seenViewed.add(entry.ad.id)
    recentlyViewed.push(entry)
  }
  recentlyViewed.sort((a, b) => b.viewedAt - a.viewedAt)

  return sanitizeLocalData({
    version: STORAGE_VERSION,
    savedAds: mergeSavedAds(stored.savedAds, local.savedAds),
    collections: { ...stored.collections, ...local.collections },
    // Same-id local entries win; sanitizeLocalData dedupes remaining entries by
    // canonical search key, keeping the newest createdAt (ties keep stored).
    savedSearches: { ...stored.savedSearches, ...local.savedSearches },
    compare,
    recentSearches,
    recentlyViewed,
    // Persisted preference wins unless the user explicitly toggled it before hydration.
    displayCurrency: currencyTouched ? local.displayCurrency : stored.displayCurrency,
    drafts: { ...stored.drafts, ...local.drafts },
    linkedAccountId: linkedAccountChangedBeforeHydration
      ? local.linkedAccountId
      : stored.linkedAccountId,
    pendingSavedAds: { ...stored.pendingSavedAds, ...local.pendingSavedAds },
    pendingSavedSearches: { ...stored.pendingSavedSearches, ...local.pendingSavedSearches },
  })
}

async function hydrate(): Promise<void> {
  attachClientListeners()
  let stored: StoredCandidate | null = null
  let latestSource: LatestDurableSource = { chosen: null, maxUpdatedAt: 0, idbBackend: null }
  try {
    const source = await readLatestDurableSource()
    latestSource = source
    stored = source.chosen
  } catch {
    stored = null
  }
  if (hydrated) return

  const wasDirty = dirtyBeforeHydration
  const wasCleared = clearedBeforeHydration
  if (wasDirty) {
    if (stored) {
      if (!wasCleared) {
        const merged = mergeLocalData(stored.data, state, currencyChangedBeforeHydration)
        const baseMeta = stored.meta
        absorbMetaClock(baseMeta)
        meta = bumpMetaForDiff(baseMeta, stored.data, merged)
        state = merged
      } else {
        const baseMeta = stored.meta
        absorbMetaClock(baseMeta)
        meta = bumpMetaForDiff(baseMeta, stored.data, state)
      }
    }
    dirtyBeforeHydration = false
    clearedBeforeHydration = false
  } else {
    state = stored?.data ?? emptyLocalData()
    meta = stored?.meta ?? emptyStoreMeta()
    absorbMetaClock(meta)
  }
  currencyChangedBeforeHydration = false
  linkedAccountChangedBeforeHydration = false
  hydrated = true
  snapshot = freezeSnapshot(state, true)
  notifyListeners()

  // If a newer localStorage fallback was chosen while IndexedDB is stale,
  // repair IndexedDB best-effort so the next load does not serve stale data.
  if (!wasDirty && stored && stored.kind === 'localStorage' && latestSource.idbBackend) {
    const repairRaw = serializeStoredPayload(
      state,
      meta,
      nextPersistTimestamp(latestSource.maxUpdatedAt),
    )
    if (repairRaw !== null) {
      try {
        await latestSource.idbBackend.write(repairRaw)
      } catch {
        // The fallback remains authoritative until a later write succeeds.
      }
    }
  }
}

let hydrationPromise: Promise<void> | null = null

export function ensureLocalStoreHydrated(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  hydrationPromise ??= hydrate()
  return hydrationPromise
}

/** Resets module state for tests. Pending writes are flushed first. */
export async function resetLocalStoreForTests(): Promise<void> {
  await flushLocalStoreWrites()
  state = emptyLocalData()
  meta = emptyStoreMeta()
  hydrated = false
  dirtyBeforeHydration = false
  clearedBeforeHydration = false
  currencyChangedBeforeHydration = false
  linkedAccountChangedBeforeHydration = false
  savedRevision = 0
  savedOwnershipEpoch = 0
  changeRevision = 0
  persistedRevision = 0
  forceWriteEpoch = 0
  persistedForceWriteEpoch = 0
  hydrationPromise = null
  writeQueue = Promise.resolve()
  queuedPersistTasks = 0
  remoteReloadQueued = false
  cachedIdbBackend = null
  idbOpenPromise = null
  snapshot = SERVER_SNAPSHOT
  setPersistenceSnapshot(IDLE_PERSISTENCE_SNAPSHOT, true)
  for (const listener of Array.from(resetListeners)) {
    try {
      listener()
    } catch {
      // Test reset listeners are best-effort.
    }
  }
}

// ---------------------------------------------------------------------------
// Saved ads
// ---------------------------------------------------------------------------

export function toggleSavedAd(ad: AdSummary): boolean {
  const key = String(ad.id)
  if (Object.hasOwn(state.savedAds, key)) {
    const savedAds = { ...state.savedAds }
    delete savedAds[key]
    const pendingSavedAds = { ...state.pendingSavedAds }
    delete pendingSavedAds[key]
    commit({ ...state, savedAds, pendingSavedAds })
    return false
  }
  const entry: SavedAd = { ad, note: '', collectionIds: [], savedAt: nowIso() }
  commit({
    ...state,
    savedAds: { ...state.savedAds, [key]: entry },
    pendingSavedAds: { ...state.pendingSavedAds, [key]: true },
  })
  return true
}

export function addSavedAd(ad: AdSummary, note?: string): void {
  const key = String(ad.id)
  const existing = state.savedAds[key]
  if (existing) {
    if (note === undefined) return
    const nextNote = normalizeNote(note)
    if (nextNote === existing.note) return
    commit({
      ...state,
      savedAds: { ...state.savedAds, [key]: { ...existing, note: nextNote } },
    })
    return
  }
  const entry: SavedAd = {
    ad,
    note: normalizeNote(note ?? ''),
    collectionIds: [],
    savedAt: nowIso(),
  }
  commit({
    ...state,
    savedAds: { ...state.savedAds, [key]: entry },
    pendingSavedAds: { ...state.pendingSavedAds, [key]: true },
  })
}

export function removeSavedAd(id: number): void {
  const key = String(id)
  if (!Object.hasOwn(state.savedAds, key)) return
  const savedAds = { ...state.savedAds }
  delete savedAds[key]
  const pendingSavedAds = { ...state.pendingSavedAds }
  delete pendingSavedAds[key]
  commit({ ...state, savedAds, pendingSavedAds })
}

/** Restores a rolled-back saved ad with its original metadata and timestamp. */
export function restoreSavedAd(saved: SavedAd): void {
  const key = String(saved.ad.id)
  if (Object.hasOwn(state.savedAds, key)) return
  commit({ ...state, savedAds: { ...state.savedAds, [key]: saved } })
}

export function setSavedAdNote(id: number, note: string): void {
  const key = String(id)
  const existing = state.savedAds[key]
  if (!existing) return
  const nextNote = normalizeNote(note)
  if (existing.note === nextNote) return
  commit({
    ...state,
    savedAds: { ...state.savedAds, [key]: { ...existing, note: nextNote } },
  })
}

export function setSavedAdCollections(id: number, collectionIds: string[]): void {
  const key = String(id)
  const existing = state.savedAds[key]
  if (!existing) return
  const nextIds: string[] = []
  for (const collectionId of collectionIds) {
    if (!Object.hasOwn(state.collections, collectionId)) continue
    if (nextIds.includes(collectionId)) continue
    nextIds.push(collectionId)
  }
  if (sameStringArray(existing.collectionIds, nextIds)) return
  commit({
    ...state,
    savedAds: { ...state.savedAds, [key]: { ...existing, collectionIds: nextIds } },
  })
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export function createCollection(name: string): Collection {
  const normalized = normalizeCollectionName(name)
  const collection: Collection = { id: createId(), name: normalized, createdAt: nowIso() }
  commit({
    ...state,
    collections: { ...state.collections, [collection.id]: collection },
  })
  return collection
}

export function renameCollection(id: string, name: string): void {
  const existing = state.collections[id]
  if (!existing) return
  const normalized = normalizeCollectionName(name)
  if (existing.name === normalized) return
  commit({
    ...state,
    collections: { ...state.collections, [id]: { ...existing, name: normalized } },
  })
}

export function deleteCollection(id: string): void {
  if (!Object.hasOwn(state.collections, id)) return
  const collections = { ...state.collections }
  delete collections[id]
  let refsChanged = false
  const savedAds: Record<string, SavedAd> = {}
  for (const [key, saved] of Object.entries(state.savedAds)) {
    if (!saved.collectionIds.includes(id)) {
      savedAds[key] = saved
      continue
    }
    savedAds[key] = { ...saved, collectionIds: saved.collectionIds.filter((cid) => cid !== id) }
    refsChanged = true
  }
  commit({ ...state, collections, savedAds: refsChanged ? savedAds : state.savedAds })
}

// ---------------------------------------------------------------------------
// Saved searches & recent searches
// ---------------------------------------------------------------------------

export function saveSearch(label: string, search: SearchUrlState): SavedSearch {
  const canonical = canonicalizeSearch(search)
  const normalizedLabel = normalizeLabel(label, canonical.search)
  for (const existing of Object.values(state.savedSearches)) {
    if (searchKeyOf(existing.search) !== canonical.key) continue
    const updated: SavedSearch = {
      ...existing,
      label: normalizedLabel,
      search: canonical.search,
      createdAt: nowIso(),
    }
    commit({
      ...state,
      savedSearches: { ...state.savedSearches, [existing.id]: updated },
      pendingSavedSearches: { ...state.pendingSavedSearches, [existing.id]: true },
    })
    return updated
  }
  const entry: SavedSearch = {
    id: createId(),
    label: normalizedLabel,
    search: canonical.search,
    createdAt: nowIso(),
  }
  commit({
    ...state,
    savedSearches: { ...state.savedSearches, [entry.id]: entry },
    pendingSavedSearches: { ...state.pendingSavedSearches, [entry.id]: true },
  })
  return entry
}

export function removeSavedSearch(id: string): void {
  if (!Object.hasOwn(state.savedSearches, id)) return
  const savedSearches = { ...state.savedSearches }
  delete savedSearches[id]
  const pendingSavedSearches = { ...state.pendingSavedSearches }
  delete pendingSavedSearches[id]
  commit({ ...state, savedSearches, pendingSavedSearches })
}

/** Restores a rolled-back saved search with its original id and timestamp. */
export function restoreSavedSearch(saved: SavedSearch): void {
  if (Object.hasOwn(state.savedSearches, saved.id)) return
  commit({ ...state, savedSearches: { ...state.savedSearches, [saved.id]: saved } })
}

export function addRecentSearch(label: string, search: SearchUrlState): RecentSearch {
  const canonical = canonicalizeSearch(search)
  const entry: RecentSearch = {
    id: createId(),
    label: normalizeLabel(label, canonical.search),
    search: canonical.search,
    searchedAt: nowIso(),
  }
  const recentSearches = [
    entry,
    ...state.recentSearches.filter((item) => searchKeyOf(item.search) !== canonical.key),
  ].slice(0, MAX_RECENT_SEARCHES)
  commit({ ...state, recentSearches })
  return entry
}

export function removeRecentSearch(id: string): void {
  if (!state.recentSearches.some((entry) => entry.id === id)) return
  commit({ ...state, recentSearches: state.recentSearches.filter((entry) => entry.id !== id) })
}

export function clearRecentSearches(): void {
  if (state.recentSearches.length === 0) return
  commit({ ...state, recentSearches: [] })
}

// ---------------------------------------------------------------------------
// Recently viewed & display currency
// ---------------------------------------------------------------------------

export function recordViewedAd(ad: AdSummary): void {
  const entry: RecentlyViewedAd = { ad, viewedAt: Date.now() }
  const recentlyViewed = [
    entry,
    ...state.recentlyViewed.filter((item) => item.ad.id !== ad.id),
  ].slice(0, MAX_RECENTLY_VIEWED)
  commit({ ...state, recentlyViewed })
}

export function removeRecentlyViewed(id: number): void {
  if (!state.recentlyViewed.some((entry) => entry.ad.id === id)) return
  commit({
    ...state,
    recentlyViewed: state.recentlyViewed.filter((entry) => entry.ad.id !== id),
  })
}

export function clearRecentlyViewed(): void {
  if (state.recentlyViewed.length === 0) return
  commit({ ...state, recentlyViewed: [] })
}

export function setDisplayCurrency(currency: DisplayCurrency): void {
  if (!hydrated) currencyChangedBeforeHydration = true
  if (state.displayCurrency === currency) {
    // An explicit pre-hydration pick must still override a stored preference.
    if (!hydrated) {
      dirtyBeforeHydration = true
      changeRevision += 1
      schedulePersist()
    }
    return
  }
  commit({ ...state, displayCurrency: currency })
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------

export function toggleCompare(ad: AdSummary): { added: boolean; full: boolean } {
  if (state.compare.some((entry) => entry.id === ad.id)) {
    commit({ ...state, compare: state.compare.filter((entry) => entry.id !== ad.id) })
    return { added: false, full: false }
  }
  if (state.compare.length >= MAX_COMPARE) return { added: false, full: true }
  const entry: CompareEntry = { id: ad.id, ad, addedAt: nowIso() }
  commit({ ...state, compare: [...state.compare, entry] })
  return { added: true, full: false }
}

export function removeCompare(id: number): void {
  if (!state.compare.some((entry) => entry.id === id)) return
  commit({ ...state, compare: state.compare.filter((entry) => entry.id !== id) })
}

export function replaceCompare(ads: readonly AdSummary[]): void {
  if (ads.length > MAX_COMPARE) {
    throw new Error(`Comparison holds at most ${MAX_COMPARE} listings.`)
  }
  if (new Set(ads.map((ad) => ad.id)).size !== ads.length) {
    throw new Error('Comparison listings must be distinct.')
  }
  const existing = new Map(state.compare.map((entry) => [entry.id, entry]))
  const compare = ads.map((ad) => existing.get(ad.id) ?? { id: ad.id, ad, addedAt: nowIso() })
  commit({ ...state, compare })
}

export function clearCompare(): void {
  if (state.compare.length === 0) return
  commit({ ...state, compare: [] })
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

export function setDraft(key: string, value: unknown): void {
  const normalizedKey = key.trim().slice(0, MAX_DRAFT_KEY_LENGTH)
  if (!normalizedKey) return
  if (value === undefined) {
    removeDraft(normalizedKey)
    return
  }
  const cloned = cloneJsonValue(value)
  if (!cloned.ok) throw new Error('Draft value must be JSON-serializable')
  if (Object.hasOwn(state.drafts, normalizedKey)) {
    let same = false
    try {
      same = JSON.stringify(state.drafts[normalizedKey]) === JSON.stringify(cloned.value)
    } catch {
      same = false
    }
    if (same) return
  }
  commit({ ...state, drafts: { ...state.drafts, [normalizedKey]: cloned.value } })
}

export function removeDraft(key: string): void {
  const normalizedKey = key.trim().slice(0, MAX_DRAFT_KEY_LENGTH)
  if (!normalizedKey || !Object.hasOwn(state.drafts, normalizedKey)) return
  const drafts = { ...state.drafts }
  delete drafts[normalizedKey]
  commit({ ...state, drafts })
}

// ---------------------------------------------------------------------------
// Account linkage & background saved sync
// ---------------------------------------------------------------------------

export function setLinkedAccountId(accountId: number | null): void {
  const next =
    typeof accountId === 'number' && Number.isSafeInteger(accountId) && accountId > 0
      ? accountId
      : null
  if (next === state.linkedAccountId) {
    // Explicit nulling also acts as a logout/expiry signal; bump the epoch even
    // when the label is already null so an in-flight first-link result aborts.
    if (next === null) savedOwnershipEpoch += 1
    return
  }
  if (!hydrated) linkedAccountChangedBeforeHydration = true
  const previousLinked = state.linkedAccountId
  if (previousLinked !== null) {
    savedOwnershipEpoch += 1
    commit({
      ...state,
      savedAds: {},
      savedSearches: {},
      collections: {},
      pendingSavedAds: {},
      pendingSavedSearches: {},
      linkedAccountId: next,
    })
    return
  }
  commit({ ...state, linkedAccountId: next })
}

/**
 * Detaches saved sync ownership on logout, session expiry, or account switch.
 * Always bumps the ownership epoch so any in-flight sync result is rejected.
 * Account-linked saved items, searches, collections and pending markers are
 * cleared; when no account is linked the local data is genuine guest state
 * and is preserved.
 */
export function detachAccountSavedState(): void {
  savedOwnershipEpoch += 1
  if (state.linkedAccountId === null) return
  commit({
    ...state,
    savedAds: {},
    savedSearches: {},
    collections: {},
    pendingSavedAds: {},
    pendingSavedSearches: {},
    linkedAccountId: null,
  })
}

/**
 * Applies one atomic reconcile result from background sync, sanitizing maps
 * and preserving the local store's cap/dedupe guarantees. When an ownership
 * token is supplied, the apply is rejected if logout/account switch/clear
 * happened after the sync started.
 */
export function applySavedSyncResult(input: {
  savedAds: Record<string, SavedAd>
  savedSearches: Record<string, SavedSearch>
  linkedAccountId?: number | null
  pendingSavedAds?: Record<string, true>
  pendingSavedSearches?: Record<string, true>
  expectedOwnership?: SavedOwnershipToken
}): boolean {
  if (input.expectedOwnership && !isSavedOwnershipCurrent(input.expectedOwnership)) {
    return false
  }
  const linkedAccountId =
    input.linkedAccountId === undefined ? state.linkedAccountId : input.linkedAccountId
  const sanitized = sanitizeLocalData({
    ...state,
    savedAds: input.savedAds,
    savedSearches: input.savedSearches,
    linkedAccountId,
    pendingSavedAds: input.pendingSavedAds ?? state.pendingSavedAds,
    pendingSavedSearches: input.pendingSavedSearches ?? state.pendingSavedSearches,
  })
  if (
    JSON.stringify(sanitized.savedAds) === JSON.stringify(state.savedAds) &&
    JSON.stringify(sanitized.savedSearches) === JSON.stringify(state.savedSearches) &&
    JSON.stringify(sanitized.pendingSavedAds) === JSON.stringify(state.pendingSavedAds) &&
    JSON.stringify(sanitized.pendingSavedSearches) === JSON.stringify(state.pendingSavedSearches) &&
    sanitized.linkedAccountId === state.linkedAccountId
  ) {
    return true
  }
  commit({
    ...state,
    savedAds: sanitized.savedAds,
    savedSearches: sanitized.savedSearches,
    pendingSavedAds: sanitized.pendingSavedAds,
    pendingSavedSearches: sanitized.pendingSavedSearches,
    linkedAccountId: sanitized.linkedAccountId,
  })
  return true
}

// ---------------------------------------------------------------------------
// Bulk operations
// ---------------------------------------------------------------------------

export function clearAllData(): void {
  savedOwnershipEpoch += 1
  forceWriteEpoch += 1
  const next = emptyLocalData()
  if (!hydrated) {
    dirtyBeforeHydration = true
    clearedBeforeHydration = true
  }
  if (stringifyData(state) === stringifyData(next)) {
    state = next
    changeRevision += 1
    schedulePersist()
    return
  }
  commit(next)
}

export function exportLocalData(): string {
  try {
    // Device linkage and unsynced markers are not portable saved data.
    return JSON.stringify(
      {
        ...state,
        linkedAccountId: null,
        pendingSavedAds: {},
        pendingSavedSearches: {},
      },
      null,
      2,
    )
  } catch {
    return JSON.stringify(emptyLocalData())
  }
}

export function importLocalData(raw: string): { ok: true } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'Invalid JSON' }
  }
  if (!isRecord(parsed)) return { ok: false, error: 'Data must be a JSON object' }
  let sanitized: LocalData
  try {
    sanitized = {
      ...sanitizeLocalData(parsed),
      linkedAccountId: null,
      pendingSavedAds: {},
      pendingSavedSearches: {},
    }
  } catch {
    return { ok: false, error: 'Invalid data' }
  }
  savedOwnershipEpoch += 1
  forceWriteEpoch += 1
  if (!hydrated) {
    dirtyBeforeHydration = true
    clearedBeforeHydration = true
  }
  if (stringifyData(state) === stringifyData(sanitized)) {
    state = sanitized
    changeRevision += 1
    schedulePersist()
    return { ok: true }
  }
  commit(sanitized)
  return { ok: true }
}
