import type { DisplayCurrency } from './currency'
import type { AdBadges, AdImageSet, AdSummary, CurrencyCode, Price, PriceKind } from './domain'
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
  return {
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

let state: LocalData = emptyLocalData()
let hydrated = false
let dirtyBeforeHydration = false
let clearedBeforeHydration = false
let currencyChangedBeforeHydration = false
let linkedAccountChangedBeforeHydration = false
let savedRevision = 0
let savedOwnershipEpoch = 0
let snapshot: LocalSnapshot = SERVER_SNAPSHOT
const listeners = new Set<() => void>()
const resetListeners = new Set<() => void>()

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
  if (next.savedAds !== state.savedAds || next.savedSearches !== state.savedSearches) {
    savedRevision += 1
  }
  if (next.linkedAccountId !== state.linkedAccountId) {
    savedOwnershipEpoch += 1
  }
  state = next
  snapshot = freezeSnapshot(next, hydrated)
  if (!hydrated) dirtyBeforeHydration = true
  notifyListeners()
  schedulePersist()
}

// ---------------------------------------------------------------------------
// Storage backends
// ---------------------------------------------------------------------------

type BackendKind = 'indexeddb' | 'localStorage' | 'memory'

interface StoreBackend {
  kind: BackendKind
  read: () => Promise<string | null>
  write: (raw: string) => Promise<void>
}

let memoryRaw: string | null = null
const memoryBackend: StoreBackend = {
  kind: 'memory',
  read: () => Promise.resolve(memoryRaw),
  write: (raw: string) => {
    memoryRaw = raw
    return Promise.resolve()
  },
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
    write: (raw: string) => {
      try {
        storage.setItem(STORAGE_KEY, raw)
        return Promise.resolve()
      } catch {
        return Promise.reject(new Error('localStorage write failed'))
      }
    },
  }
}

function getUsableLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    const storage = window.localStorage
    const probeKey = 'reklama55:store-probe'
    storage.setItem(probeKey, '1')
    storage.removeItem(probeKey)
    return storage
  } catch {
    return null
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

let backendPromise: Promise<StoreBackend> | null = null

async function resolveBackend(): Promise<StoreBackend> {
  if (typeof window === 'undefined') return memoryBackend
  if (typeof indexedDB !== 'undefined') {
    const db = await openIdb()
    if (db) return createIdbBackend(db)
  }
  const storage = getUsableLocalStorage()
  if (storage) return createLocalStorageBackend(storage)
  return memoryBackend
}

function getBackend(): Promise<StoreBackend> {
  backendPromise ??= resolveBackend()
  return backendPromise
}

function parseStoredRaw(raw: string): LocalData | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    return sanitizeLocalData(parsed)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Persistence, broadcast, cross-tab reload
// ---------------------------------------------------------------------------

let channel: BroadcastChannel | null = null
let listenersAttached = false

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

async function persistCurrentState(): Promise<void> {
  if (typeof window === 'undefined') return
  const raw = stringifyData(state)
  if (raw === null) return
  const backend = await getBackend()
  try {
    await backend.write(raw)
  } catch {
    if (backend.kind === 'localStorage') return
    const storage = getUsableLocalStorage()
    if (!storage) return
    const fallback = createLocalStorageBackend(storage)
    backendPromise = Promise.resolve(fallback)
    try {
      await fallback.write(raw)
    } catch {
      return
    }
  }
  broadcastChange()
}

let writeQueue: Promise<void> = Promise.resolve()

async function runPersistTask(): Promise<void> {
  await ensureLocalStoreHydrated()
  await persistCurrentState()
}

function schedulePersist(): void {
  if (typeof window === 'undefined') return
  writeQueue = writeQueue.then(runPersistTask).catch(() => {
    // Persistence failures leave the in-memory state intact.
  })
}

/** Resolves once all queued persistence writes have completed. */
export async function flushLocalStoreWrites(): Promise<void> {
  if (typeof window === 'undefined') return
  const pending = writeQueue
  await pending
  if (pending !== writeQueue) await flushLocalStoreWrites()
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
  void reloadFromBackend().finally(() => {
    remoteReloadInFlight = false
    if (remoteReloadQueued) {
      remoteReloadQueued = false
      requestRemoteReload()
    }
  })
}

async function reloadFromBackend(): Promise<void> {
  const before = stringifyData(state)
  let raw: string | null = null
  try {
    const backend = await getBackend()
    raw = await backend.read()
  } catch {
    return
  }
  if (!hydrated) return
  // A local mutation happened while reading; it will persist and broadcast itself.
  if (stringifyData(state) !== before) return
  const next = raw === null ? emptyLocalData() : parseStoredRaw(raw)
  if (!next) return
  const nextRaw = stringifyData(next)
  if (nextRaw !== null && nextRaw === before) return
  const previous = state
  state = next
  if (next.savedAds !== previous.savedAds || next.savedSearches !== previous.savedSearches) {
    savedRevision += 1
  }
  if (next.linkedAccountId !== previous.linkedAccountId) {
    savedOwnershipEpoch += 1
  }
  snapshot = freezeSnapshot(state, true)
  notifyListeners()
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
  let stored: LocalData | null = null
  try {
    const backend = await getBackend()
    const raw = await backend.read()
    if (raw !== null) stored = parseStoredRaw(raw)
  } catch {
    stored = null
  }
  if (hydrated) return

  if (dirtyBeforeHydration) {
    // Mutations made before hydration win; stored data is merged in underneath
    // (or discarded entirely after clearAllData/import).
    if (!clearedBeforeHydration && stored) {
      state = mergeLocalData(stored, state, currencyChangedBeforeHydration)
    }
    dirtyBeforeHydration = false
    clearedBeforeHydration = false
  } else {
    state = stored ?? emptyLocalData()
  }
  currencyChangedBeforeHydration = false
  linkedAccountChangedBeforeHydration = false
  hydrated = true
  snapshot = freezeSnapshot(state, true)
  notifyListeners()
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
  hydrated = false
  dirtyBeforeHydration = false
  clearedBeforeHydration = false
  currencyChangedBeforeHydration = false
  linkedAccountChangedBeforeHydration = false
  savedRevision = 0
  savedOwnershipEpoch = 0
  hydrationPromise = null
  writeQueue = Promise.resolve()
  remoteReloadQueued = false
  snapshot = SERVER_SNAPSHOT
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
  const next = emptyLocalData()
  if (!hydrated) {
    dirtyBeforeHydration = true
    clearedBeforeHydration = true
  }
  if (stringifyData(state) === stringifyData(next)) {
    state = next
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
  if (!hydrated) {
    dirtyBeforeHydration = true
    clearedBeforeHydration = true
  }
  if (stringifyData(state) === stringifyData(sanitized)) {
    state = sanitized
    schedulePersist()
    return { ok: true }
  }
  commit(sanitized)
  return { ok: true }
}
