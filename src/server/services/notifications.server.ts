import { isValidAccountEmail } from '#/lib/account'
import { canonicalSavedSearchQuery, parseSavedSearchQuery } from '#/lib/account-sync'
import type { Locale } from '#/lib/domain'
import type { AlertPreferences } from '#/lib/notifications'
import {
  ALERT_LABEL_MAX,
  ALERT_LIMITS,
  type AlertEvent,
  type AlertInput,
  type AlertPayload,
  type AlertState,
  type AlertSubscription,
  type AlertType,
} from '#/lib/notifications'
import { hasActiveFilters } from '#/lib/search-params'
import { toPlainLine } from '#/lib/text'
import { AccountConfigError } from '#/server/account-crypto.server'
import { decryptRecipient, encryptRecipient } from '#/server/notifications/email.server'

import { AccountServiceError, fetchUserInfo } from './account.server'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAX_INBOX_EVENTS = 100
const ACTIVITY_REFRESH_MS = 24 * 60 * 60 * 1000
const ALERT_TYPES: ReadonlySet<string> = new Set([
  'drop',
  'rise',
  'target',
  'added',
  'new',
  'budget',
])
const AD_MODES = new Set<AlertInput['mode']>(['drop', 'change', 'target', 'added'])
const SUPPORTED_CURRENCIES = new Set(['EUR', 'MKD', 'USD'])

interface AlertUserRow {
  user_id: number
  email: string | null
  locale: string
  email_enabled: number
  in_app_enabled: number
  immediate: number
  updated_at: number
}

interface AlertSubscriptionRow {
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
}

interface AlertEventRow {
  id: string
  user_id: number
  subscription_id: string
  ad_id: number
  type: string
  payload: string
  created_at: number
  read_at: number | null
  in_app: number
  email_status: string
  attempts: number
  retry_at: number
  dedupe_key: string
}

interface AlertIdentity {
  userId: number
  emailAvailable: boolean
  verifiedEmail: string | null
}

interface NormalizedAlertInput {
  kind: AlertInput['kind']
  target: string
  label: string
  mode: AlertInput['mode']
  threshold: number | null
  currency: string | null
  thresholdProvided: boolean
  currencyProvided: boolean
}

function requireDb(env: Env): D1Database {
  const db = env.DB
  if (!db) throw new AccountConfigError('D1 DB binding is not configured')
  return db
}

function hasValidAlertSiteUrl(env: Env): boolean {
  const raw = env.ALERT_SITE_URL
  if (typeof raw !== 'string' || !raw.trim()) return false
  try {
    const url = new URL(raw.trim())
    return url.protocol === 'https:' && url.hostname.length > 0
  } catch {
    return false
  }
}

function emailChannelConfigured(env: Env): boolean {
  return (
    typeof env.ALERT_FROM === 'string' &&
    env.ALERT_FROM.trim().length > 0 &&
    hasValidAlertSiteUrl(env)
  )
}

function defaultPreferences(emailAvailable: boolean): AlertPreferences {
  return {
    emailEnabled: emailAvailable,
    inAppEnabled: true,
    immediate: false,
  }
}

function effectivePreferences(row: AlertUserRow, emailAvailable: boolean): AlertPreferences {
  return {
    emailEnabled: Boolean(row.email_enabled) && emailAvailable,
    inAppEnabled: Boolean(row.in_app_enabled),
    immediate: Boolean(row.immediate),
  }
}

function resultChanges(result: D1Result | undefined): number {
  const changes = result?.meta?.changes
  return typeof changes === 'number' ? changes : 0
}

/**
 * Resolves the upstream account identity for alerts. The upstream user id is
 * authoritative; only a verified upstream email can become a recipient.
 */
async function readAlertIdentity(env: Env, token: string): Promise<AlertIdentity> {
  const user = await fetchUserInfo(token)
  const userId = user.id
  if (userId == null || !Number.isSafeInteger(userId) || userId <= 0) {
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
  const verifiedEmail =
    user.isEmailVerified && isValidAccountEmail(user.email) ? user.email.trim() : null
  return {
    userId,
    emailAvailable: verifiedEmail != null && emailChannelConfigured(env),
    verifiedEmail,
  }
}

async function loadAlertUser(db: D1Database, userId: number): Promise<AlertUserRow | null> {
  return db
    .prepare(
      'SELECT user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at FROM alert_users WHERE user_id = ?1',
    )
    .bind(userId)
    .first<AlertUserRow>()
}

async function cancelPendingAlertEmails(db: D1Database, userId: number): Promise<void> {
  await db
    .prepare(
      "UPDATE alert_events SET email_status = 'disabled' WHERE user_id = ?1 AND email_status = 'pending'",
    )
    .bind(userId)
    .run()
}

/**
 * Refreshes recipient and activity state for an existing alert user.
 *
 * - The encrypted recipient is compared against the verified upstream email
 *   before re-encrypting, so routine GETs do not rewrite randomized ciphertext.
 * - An unavailable/unverified recipient is cleared and pending emails are
 *   cancelled instead of queued for later delivery.
 * - Activity is timestamped at most once per refresh interval.
 */
async function refreshExistingAlertUser(
  env: Env,
  db: D1Database,
  identity: AlertIdentity,
  row: AlertUserRow,
): Promise<AlertUserRow> {
  let nextEmail = row.email
  let emailChanged = false
  if (identity.emailAvailable && identity.verifiedEmail) {
    const current = row.email ? await decryptRecipient(env, row.email) : null
    if (!current || current !== identity.verifiedEmail) {
      nextEmail = await encryptRecipient(env, identity.verifiedEmail)
      if (nextEmail !== row.email) emailChanged = true
    }
  } else if (row.email != null) {
    nextEmail = null
    emailChanged = true
  }
  const now = Date.now()
  if (emailChanged) {
    await db
      .prepare('UPDATE alert_users SET email = ?1, updated_at = ?2 WHERE user_id = ?3')
      .bind(nextEmail, now, identity.userId)
      .run()
    row.email = nextEmail
    row.updated_at = now
    if (nextEmail === null) await cancelPendingAlertEmails(db, identity.userId)
  } else if (now - row.updated_at >= ACTIVITY_REFRESH_MS) {
    await db
      .prepare('UPDATE alert_users SET updated_at = ?1 WHERE user_id = ?2')
      .bind(now, identity.userId)
      .run()
    row.updated_at = now
  }
  return row
}

/**
 * Creates or refreshes the alert user only on explicit account actions
 * (subscribe/preferences). The default email channel is enabled only when
 * email is available at creation time, so a later verified email never opts
 * the user in implicitly.
 */
async function ensureAlertUserForWrite(
  env: Env,
  db: D1Database,
  identity: AlertIdentity,
  existing: AlertUserRow | null,
  locale: Locale,
): Promise<AlertUserRow> {
  const now = Date.now()
  if (existing) {
    const row = await refreshExistingAlertUser(env, db, identity, existing)
    if (row.locale !== locale) {
      await db
        .prepare('UPDATE alert_users SET locale = ?1, updated_at = ?2 WHERE user_id = ?3')
        .bind(locale, now, identity.userId)
        .run()
      row.locale = locale
      row.updated_at = now
    }
    return row
  }
  const email =
    identity.emailAvailable && identity.verifiedEmail
      ? await encryptRecipient(env, identity.verifiedEmail)
      : null
  const row: AlertUserRow = {
    user_id: identity.userId,
    email,
    locale,
    email_enabled: identity.emailAvailable ? 1 : 0,
    in_app_enabled: 1,
    immediate: 0,
    updated_at: now,
  }
  const inserted = await db
    .prepare(
      'INSERT INTO alert_users (user_id, email, locale, email_enabled, in_app_enabled, immediate, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(user_id) DO NOTHING',
    )
    .bind(
      row.user_id,
      row.email,
      row.locale,
      row.email_enabled,
      row.in_app_enabled,
      row.immediate,
      row.updated_at,
    )
    .run()
  if (resultChanges(inserted) === 0) {
    const raced = await loadAlertUser(db, identity.userId)
    if (raced) {
      const refreshed = await refreshExistingAlertUser(env, db, identity, raced)
      if (refreshed.locale !== locale) {
        await db
          .prepare('UPDATE alert_users SET locale = ?1, updated_at = ?2 WHERE user_id = ?3')
          .bind(locale, now, identity.userId)
          .run()
        refreshed.locale = locale
        refreshed.updated_at = now
      }
      return refreshed
    }
  }
  return row
}

function isAlertMode(value: string): value is AlertSubscription['mode'] {
  return (
    value === 'drop' ||
    value === 'change' ||
    value === 'target' ||
    value === 'added' ||
    value === 'search'
  )
}

function mapSubscriptionRow(
  row: AlertSubscriptionRow,
  preferences: AlertPreferences,
): AlertSubscription {
  return {
    id: row.id,
    kind: row.kind === 'search' ? 'search' : 'ad',
    target: row.target,
    label: row.label,
    mode: isAlertMode(row.mode) ? row.mode : 'drop',
    threshold: row.threshold,
    currency: row.currency,
    emailEnabled: Boolean(row.email_enabled) && preferences.emailEnabled,
  }
}

function parsePayload(raw: string): AlertPayload {
  const fallback: AlertPayload = {
    title: '',
    imageUrl: null,
    amount: null,
    previous: null,
    currency: 'EUR',
  }
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (!value || typeof value !== 'object') return fallback
  const record = value as Record<string, unknown>
  const payload: AlertPayload = {
    title:
      typeof record.title === 'string' ? toPlainLine(record.title).slice(0, 240) : fallback.title,
    imageUrl:
      typeof record.imageUrl === 'string' && record.imageUrl.trim()
        ? record.imageUrl.slice(0, 1000)
        : null,
    amount:
      typeof record.amount === 'number' && Number.isFinite(record.amount) ? record.amount : null,
    previous:
      typeof record.previous === 'number' && Number.isFinite(record.previous)
        ? record.previous
        : null,
    currency:
      typeof record.currency === 'string' && record.currency.trim()
        ? record.currency.slice(0, 8)
        : fallback.currency,
  }
  if (typeof record.city === 'string') {
    const city = toPlainLine(record.city).slice(0, 120)
    if (city) payload.city = city
  }
  if (typeof record.category === 'string') {
    const category = toPlainLine(record.category).slice(0, 160)
    if (category) payload.category = category
  }
  if (Array.isArray(record.specs)) {
    const specs = record.specs
      .filter((item): item is string => typeof item === 'string')
      .map((item) => toPlainLine(item).slice(0, 160))
      .filter(Boolean)
      .slice(0, 12)
    if (specs.length > 0) payload.specs = specs
  }
  return payload
}

function isAlertType(value: string): value is AlertType {
  return ALERT_TYPES.has(value)
}

function mapEventRow(row: AlertEventRow): AlertEvent {
  const type: AlertType = isAlertType(row.type) ? row.type : 'new'
  return {
    id: row.id,
    adId: row.ad_id,
    type,
    payload: parsePayload(row.payload),
    createdAt: row.created_at,
    read: row.read_at != null,
    subscriptionId: row.subscription_id,
  }
}

function normalizeTarget(input: AlertInput): string {
  if (input.kind === 'ad') {
    const trimmed = input.target.trim()
    if (!/^[1-9]\d{0,9}$/.test(trimmed)) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false, { target: 'Invalid value' })
    }
    const value = Number(trimmed)
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false, { target: 'Invalid value' })
    }
    return String(value)
  }
  const state = parseSavedSearchQuery(input.target)
  if (!hasActiveFilters(state)) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { target: 'Invalid value' })
  }
  const canonical = canonicalSavedSearchQuery(state)
  if (!canonical) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { target: 'Invalid value' })
  }
  return canonical
}

function normalizeLabel(raw: string): string {
  const label = toPlainLine(raw).slice(0, ALERT_LABEL_MAX)
  if (!label) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { label: 'Invalid value' })
  }
  return label
}

function normalizeCurrency(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const currency = raw.trim().toUpperCase()
  if (!currency) return null
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { currency: 'Invalid value' })
  }
  return currency
}

function normalizeThreshold(raw: number | null | undefined): number | null {
  if (raw == null) return null
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw
  throw new AccountServiceError('VALIDATION_ERROR', 400, false, { threshold: 'Invalid value' })
}

function validateAlertInput(input: AlertInput): NormalizedAlertInput {
  if (input.kind === 'ad') {
    if (!AD_MODES.has(input.mode)) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false, { mode: 'Invalid value' })
    }
  } else if (input.mode !== 'search') {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { mode: 'Invalid value' })
  }
  const target = normalizeTarget(input)
  const label = normalizeLabel(input.label)
  const currency = normalizeCurrency(input.currency)
  const threshold = normalizeThreshold(input.threshold)
  if (input.mode === 'target') {
    if (threshold == null) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false, { threshold: 'Invalid value' })
    }
    if (currency == null) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false, { currency: 'Invalid value' })
    }
  }
  return {
    kind: input.kind,
    target,
    label,
    mode: input.mode,
    threshold,
    currency,
    thresholdProvided: input.threshold !== undefined,
    currencyProvided: input.currency !== undefined,
  }
}

async function loadAlertSubscription(
  db: D1Database,
  userId: number,
  kind: AlertInput['kind'],
  target: string,
): Promise<AlertSubscriptionRow | null> {
  return db
    .prepare(
      'SELECT id, user_id, kind, target, label, mode, threshold, currency, email_enabled, created_at, next_check, initialized, misses FROM alert_subscriptions WHERE user_id = ?1 AND kind = ?2 AND target = ?3',
    )
    .bind(userId, kind, target)
    .first<AlertSubscriptionRow>()
}

interface ExistingSubscriptionDecision {
  apply: boolean
  label: string
  mode: string
  threshold: number | null
  currency: string | null
}

/**
 * An existing subscription is reconfigured only when the request explicitly
 * supplies the optional configuration fields and the requested mode is a
 * compatible update. Minimal/default requests and destructive target-alert
 * downgrades keep the stored configuration (and its email opt-in) intact.
 */
function resolveExistingSubscriptionWrite(
  existing: AlertSubscriptionRow,
  input: NormalizedAlertInput,
): ExistingSubscriptionDecision {
  const preserve: ExistingSubscriptionDecision = {
    apply: false,
    label: existing.label,
    mode: existing.mode,
    threshold: existing.threshold,
    currency: existing.currency,
  }
  if (!input.thresholdProvided || !input.currencyProvided) return preserve
  if (existing.mode === 'target' && input.mode !== 'target') return preserve
  if (existing.mode !== 'target' && input.mode !== 'target' && existing.mode !== input.mode) {
    return preserve
  }
  const threshold =
    input.mode === 'target'
      ? input.threshold
      : input.threshold === null && existing.threshold != null
        ? existing.threshold
        : input.threshold
  const currency =
    input.mode === 'target'
      ? input.currency
      : input.currency === null && existing.currency != null
        ? existing.currency
        : input.currency
  return {
    apply: true,
    label: input.label,
    mode: input.mode,
    threshold,
    currency,
  }
}

async function applyExistingSubscriptionUpdate(
  db: D1Database,
  userId: number,
  id: string,
  decision: ExistingSubscriptionDecision,
): Promise<void> {
  await db
    .prepare(
      `UPDATE alert_subscriptions
       SET label = ?1, mode = ?2, threshold = ?3, currency = ?4,
           email_enabled = 1
       WHERE id = ?5 AND user_id = ?6`,
    )
    .bind(decision.label, decision.mode, decision.threshold, decision.currency, id, userId)
    .run()
}

export async function getAlertState(env: Env, token: string): Promise<AlertState> {
  const db = requireDb(env)
  const identity = await readAlertIdentity(env, token)
  let row = await loadAlertUser(db, identity.userId)
  if (row) row = await refreshExistingAlertUser(env, db, identity, row)
  const preferences = row
    ? effectivePreferences(row, identity.emailAvailable)
    : defaultPreferences(identity.emailAvailable)
  if (!row) {
    return {
      preferences,
      subscriptions: [],
      events: [],
      emailAvailable: identity.emailAvailable,
    }
  }
  const subscriptionResult = await db
    .prepare(
      'SELECT id, user_id, kind, target, label, mode, threshold, currency, email_enabled, created_at, next_check, initialized, misses FROM alert_subscriptions WHERE user_id = ?1 ORDER BY created_at ASC, id ASC',
    )
    .bind(identity.userId)
    .all<AlertSubscriptionRow>()
  const eventResult = await db
    .prepare(
      'SELECT id, user_id, subscription_id, ad_id, type, payload, created_at, read_at, in_app, email_status, attempts, retry_at, dedupe_key FROM alert_events WHERE user_id = ?1 AND in_app = 1 ORDER BY created_at DESC, id DESC LIMIT ?2',
    )
    .bind(identity.userId, MAX_INBOX_EVENTS)
    .all<AlertEventRow>()
  return {
    preferences,
    subscriptions: (subscriptionResult.results ?? []).map((item) =>
      mapSubscriptionRow(item, preferences),
    ),
    events: (eventResult.results ?? []).map(mapEventRow),
    emailAvailable: identity.emailAvailable,
  }
}

export async function subscribeAlert(
  env: Env,
  token: string,
  input: AlertInput,
  locale: Locale,
): Promise<void> {
  const normalized = validateAlertInput(input)
  const db = requireDb(env)
  const identity = await readAlertIdentity(env, token)
  const existingSubscription = await loadAlertSubscription(
    db,
    identity.userId,
    normalized.kind,
    normalized.target,
  )
  if (existingSubscription) {
    const decision = resolveExistingSubscriptionWrite(existingSubscription, normalized)
    if (!decision.apply) return
    const existingUser = await loadAlertUser(db, identity.userId)
    await ensureAlertUserForWrite(env, db, identity, existingUser, locale)
    await applyExistingSubscriptionUpdate(db, identity.userId, existingSubscription.id, decision)
    return
  }

  const existingUser = await loadAlertUser(db, identity.userId)
  await ensureAlertUserForWrite(env, db, identity, existingUser, locale)

  const now = Date.now()
  const limit = ALERT_LIMITS[normalized.kind]
  const result = await db
    .prepare(
      `INSERT INTO alert_subscriptions (
         id, user_id, kind, target, label, mode, threshold, currency,
         email_enabled, created_at, next_check, initialized, misses
       )
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10, 0, 0
       WHERE (
         SELECT COUNT(*) FROM alert_subscriptions
         WHERE user_id = ?2 AND kind = ?3
       ) < ?11
       ON CONFLICT(user_id, kind, target) DO NOTHING`,
    )
    .bind(
      crypto.randomUUID(),
      identity.userId,
      normalized.kind,
      normalized.target,
      normalized.label,
      normalized.mode,
      normalized.threshold,
      normalized.currency,
      now,
      now,
      limit,
    )
    .run()
  if (resultChanges(result) === 0) {
    // A concurrent request may have created the same target between the lookup
    // and insert; resolve that race with the same preservation rules.
    const raced = await loadAlertSubscription(
      db,
      identity.userId,
      normalized.kind,
      normalized.target,
    )
    if (raced) {
      const decision = resolveExistingSubscriptionWrite(raced, normalized)
      if (decision.apply) {
        await applyExistingSubscriptionUpdate(db, identity.userId, raced.id, decision)
      }
      return
    }
    throw new AccountServiceError('ALERT_LIMIT_REACHED', 409, false)
  }
}

export async function removeAlertSubscription(env: Env, token: string, id: string): Promise<void> {
  const db = requireDb(env)
  if (!UUID_PATTERN.test(id)) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { id: 'Invalid value' })
  }
  const identity = await readAlertIdentity(env, token)
  const existingUser = await loadAlertUser(db, identity.userId)
  if (existingUser) await refreshExistingAlertUser(env, db, identity, existingUser)
  const existing = await db
    .prepare('SELECT id FROM alert_subscriptions WHERE id = ?1 AND user_id = ?2')
    .bind(id, identity.userId)
    .first<{ id: string }>()
  if (!existing) throw new AccountServiceError('ALERT_NOT_FOUND', 404, false)
  await db
    .prepare('DELETE FROM alert_subscriptions WHERE id = ?1 AND user_id = ?2')
    .bind(id, identity.userId)
    .run()
}

export async function updateAlertPreferences(
  env: Env,
  token: string,
  preferences: AlertPreferences,
  locale: Locale,
): Promise<void> {
  const db = requireDb(env)
  const identity = await readAlertIdentity(env, token)
  const existingUser = await loadAlertUser(db, identity.userId)
  await ensureAlertUserForWrite(env, db, identity, existingUser, locale)
  const now = Date.now()
  const emailEnabled = preferences.emailEnabled && identity.emailAvailable ? 1 : 0
  await db
    .prepare(
      'UPDATE alert_users SET email_enabled = ?1, in_app_enabled = ?2, immediate = ?3, locale = ?4, updated_at = ?5 WHERE user_id = ?6',
    )
    .bind(
      emailEnabled,
      preferences.inAppEnabled ? 1 : 0,
      preferences.immediate ? 1 : 0,
      locale,
      now,
      identity.userId,
    )
    .run()
  if (emailEnabled === 0) await cancelPendingAlertEmails(db, identity.userId)
}

export async function markAlertsRead(env: Env, token: string, id?: string): Promise<void> {
  const db = requireDb(env)
  if (id != null && !UUID_PATTERN.test(id)) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, { id: 'Invalid value' })
  }
  const identity = await readAlertIdentity(env, token)
  const existingUser = await loadAlertUser(db, identity.userId)
  if (!existingUser) return
  await refreshExistingAlertUser(env, db, identity, existingUser)
  const now = Date.now()
  if (id != null) {
    await db
      .prepare(
        'UPDATE alert_events SET read_at = ?1 WHERE user_id = ?2 AND id = ?3 AND in_app = 1 AND read_at IS NULL',
      )
      .bind(now, identity.userId, id)
      .run()
    return
  }
  await db
    .prepare(
      'UPDATE alert_events SET read_at = ?1 WHERE user_id = ?2 AND in_app = 1 AND read_at IS NULL',
    )
    .bind(now, identity.userId)
    .run()
}
