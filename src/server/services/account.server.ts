import type {
  AccountAdStats,
  AccountAdsData,
  AccountFavoritesData,
  AccountMessageCounts,
  AccountMessagesData,
  AccountSavedSearch,
  AccountSavedSearchesData,
  AccountUser,
} from '#/lib/account'
import {
  AD_IMAGE_NAME_PATTERN,
  adFormToUpstreamFields,
  validateAdForm,
  type AdEditRecord,
  type AdFormSchema,
  type AdFormValues,
} from '#/lib/ad-form'
import type { AdSummary } from '#/lib/domain'
import { applyPricePlausibility } from '#/lib/price-plausibility'
import { cachedJson } from '#/server/cache.server'
import {
  normalizeAccountUser,
  normalizeAdForEdit,
  normalizeAdStats,
  normalizeMessagesData,
  normalizeMyAds,
  normalizePlaceAdForm,
  normalizeSavedAds,
  normalizeSavedSearches,
  normalizeUploadFilename,
} from '#/server/upstream/account-normalize'
import {
  addUpdateAdResponseSchema,
  adForEditResponseSchema,
  loginResponseSchema,
  messageCountResponseSchema,
  messagesResponseSchema,
  myAdsResponseSchema,
  placeAdFormResponseSchema,
  savedAdsResponseSchema,
  savedSearchesResponseSchema,
  simpleEnvelopeSchema,
  statsWidgetResponseSchema,
  userInfoResponseSchema,
  type RawMyAdRow,
} from '#/server/upstream/account-raw'
import { callUpstreamJson, uploadUpstreamImage } from '#/server/upstream/client.server'

import { createTaxonomyPriceContextResolver } from './price-plausibility.server'
import { buildTaxonomyLookup, getTaxonomy } from './taxonomy.server'

export type AccountServiceErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_TAKEN'
  | 'REGISTRATION_FAILED'
  | 'INVALID_CURRENT_PASSWORD'
  | 'PASSWORD_CHANGE_FAILED'
  | 'PROFILE_UPDATE_FAILED'
  | 'RESET_FAILED'
  | 'RESEND_FAILED'
  | 'VALIDATION_ERROR'
  | 'AD_NOT_FOUND'
  | 'RECRAWL_NOT_FOUND'
  | 'RECRAWL_ALREADY_OPEN'
  | 'RECRAWL_COOLDOWN'
  | 'RECRAWL_LIMIT_REACHED'
  | 'RECRAWL_QUEUE_FULL'
  | 'AD_REJECTED'
  | 'AD_VERIFICATION_REQUIRED'
  | 'AD_UNCONFIRMED'
  | 'FORM_NOT_FOUND'
  | 'MY_ADS_FAILED'
  | 'FAVORITE_FAILED'
  | 'SAVED_SEARCH_FAILED'
  | 'SAVED_SEARCH_NOT_FOUND'
  | 'MESSAGE_NOT_FOUND'
  | 'MESSAGE_SEND_FAILED'
  | 'MESSAGE_ACTION_FAILED'
  | 'ALERT_LIMIT_REACHED'
  | 'ALERT_NOT_FOUND'
  | 'UPLOAD_FAILED'
  | 'REQUEST_TOO_LARGE'
  | 'AGENT_DISABLED'
  | 'AGENT_NOT_CONFIGURED'
  | 'AGENT_UNAVAILABLE'
  | 'ACCOUNTS_UNAVAILABLE'

export class AccountServiceError extends Error {
  readonly code: AccountServiceErrorCode
  readonly status: number
  readonly retryable: boolean
  readonly fields?: Record<string, string>

  constructor(
    code: AccountServiceErrorCode,
    status: number,
    retryable: boolean,
    fields?: Record<string, string>,
  ) {
    super(code)
    this.name = 'AccountServiceError'
    this.code = code
    this.status = status
    this.retryable = retryable
    if (fields) this.fields = fields
  }
}

interface Envelope {
  status?: boolean | null
  errorCode?: number | null
  message?: string | null
}

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024
const UPLOAD_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function logEnvelopeFailure(path: string, status: number, envelope: Envelope): void {
  console.error(
    JSON.stringify({
      message: 'account upstream error',
      path,
      status,
      errorCode: envelope.errorCode ?? null,
    }),
  )
}

function isUnauthorized(status: number, envelope: Envelope): boolean {
  const message = (envelope.message ?? '').toLowerCase()
  if (envelope.status === false) {
    if (/invalid token|missing token|недостига параметар token/.test(message)) return true
    if (envelope.errorCode === 2 && /token/.test(message)) return true
  }
  return status === 401
}

function assertAuthorized(status: number, envelope: Envelope, path: string): void {
  if (isUnauthorized(status, envelope)) {
    logEnvelopeFailure(path, status, envelope)
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
}

// ---------------------------------------------------------------------------
// W1 — identity
// ---------------------------------------------------------------------------

export async function loginAccount(
  email: string,
  password: string,
): Promise<{ token: string; userId: number; user: AccountUser }> {
  const path = 'Login'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { email, password },
    schema: loginResponseSchema,
  })
  if (data.status === false || status >= 400 || !data.token) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('INVALID_CREDENTIALS', 401, false)
  }
  const user = normalizeAccountUser(data.values[0])
  const userId = data.userId ?? user?.id ?? null
  if (!user || userId == null || !data.token) {
    throw new AccountServiceError('INVALID_CREDENTIALS', 401, false)
  }
  return { token: data.token, userId, user: { ...user, id: userId } }
}

export interface RegisterAccountInput {
  email: string
  password: string
  rePassword: string
  name: string
  telephone: string
  city: number
}

export async function registerAccount(input: RegisterAccountInput): Promise<void> {
  const path = 'Register'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: {
      email: input.email,
      password: input.password,
      rePassword: input.rePassword,
      name: input.name,
      telephone: input.telephone,
      city: String(input.city),
    },
    schema: simpleEnvelopeSchema,
  })
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    if (status === 403 || data.errorCode === 3) {
      throw new AccountServiceError('EMAIL_TAKEN', 409, false)
    }
    throw new AccountServiceError('REGISTRATION_FAILED', 400, false)
  }
}

export async function requestPasswordReset(email: string): Promise<void> {
  const path = 'ForgetPassword'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { email },
    schema: simpleEnvelopeSchema,
  })
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    // Unknown email (404 / errorCode 4) maps to the same generic accepted
    // response to prevent account enumeration. Upstream genuinely sends a
    // newly generated password by email for known accounts.
    if (status === 404 || data.errorCode === 4) return
    throw new AccountServiceError('RESET_FAILED', 502, true)
  }
}

export async function resendEmailVerification(email: string): Promise<void> {
  const path = 'ReSendEmailVerification'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { email },
    schema: simpleEnvelopeSchema,
  })
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('RESEND_FAILED', 400, false)
  }
}

export async function fetchUserInfo(token: string): Promise<AccountUser> {
  const path = 'GetUserInfo'
  const { status, data } = await callUpstreamJson({
    method: 'GET',
    path,
    query: { token },
    schema: userInfoResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
  const user = normalizeAccountUser(data.values[0])
  if (!user) {
    // A valid token with a missing user payload is not a usable session.
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
  return user
}

export interface ProfilePatch {
  name: string
  displayName?: string
  description?: string
  phone: string
  address?: string
  zipCode?: string
  website?: string
  facebook?: string
  instagram?: string
  youtube?: string
  tikTok?: string
  slogan?: string
  isCompany?: boolean
  onViber?: boolean
  onWhatsapp?: boolean
  cityId?: number | null
  municipalityId?: number | null
  latitude?: number | null
  longitude?: number | null
}

function optionalFormField(
  fields: Record<string, string>,
  key: string,
  value: string | undefined,
  maxLength: number,
): void {
  const trimmed = (value ?? '').trim().slice(0, maxLength)
  if (trimmed) fields[key] = trimmed
}

export async function updateUserProfile(token: string, patch: ProfilePatch): Promise<AccountUser> {
  const current = await fetchUserInfo(token)
  const path = 'UpdateUserInfo'
  const fields: Record<string, string> = {
    token,
    isCompany: (patch.isCompany ?? current.isCompany) ? '1' : '0',
    name: (patch.name || current.name).trim().slice(0, 120),
    catId: '0',
    phone: (patch.phone ?? current.phone).trim().slice(0, 60),
    email: current.email,
    zipCode: (patch.zipCode ?? current.zipCode).trim().slice(0, 20),
    city: String(patch.cityId ?? current.cityId ?? 1),
    opstina: String(patch.municipalityId ?? current.municipalityId ?? 0),
    lat: String(patch.latitude ?? current.latitude ?? 0),
    lon: String(patch.longitude ?? current.longitude ?? 0),
    onWhatsup: (patch.onWhatsapp ?? current.onWhatsapp) ? '1' : '0',
    onViber: (patch.onViber ?? current.onViber) ? '1' : '0',
  }
  // Optional profile fields: upstream ignores empty strings for these, so only
  // send non-empty values (documented limitation; existing values are kept).
  optionalFormField(fields, 'displayName', patch.displayName, 120)
  optionalFormField(fields, 'desc', patch.description, 1500)
  optionalFormField(fields, 'address', patch.address, 200)
  optionalFormField(fields, 'web', patch.website, 300)
  optionalFormField(fields, 'fb', patch.facebook, 300)
  optionalFormField(fields, 'instagram', patch.instagram, 120)
  optionalFormField(fields, 'youtube', patch.youtube, 300)
  optionalFormField(fields, 'tikTok', patch.tikTok, 120)
  optionalFormField(fields, 'slogan', patch.slogan, 200)

  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: fields,
    schema: userInfoResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('PROFILE_UPDATE_FAILED', 400, false)
  }
  return normalizeAccountUser(data.values[0]) ?? current
}

export async function changeAccountPassword(
  token: string,
  oldPassword: string,
  newPassword: string,
  reNewPassword: string,
): Promise<void> {
  const path = 'ChangePassword'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, oldPassword, newPassword, reNewPassword },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    if (status === 403 || data.errorCode === 3) {
      throw new AccountServiceError('INVALID_CURRENT_PASSWORD', 400, false)
    }
    throw new AccountServiceError('PASSWORD_CHANGE_FAILED', 400, false)
  }
}

// ---------------------------------------------------------------------------
// W2 — favorites + saved searches
// ---------------------------------------------------------------------------

async function taxonomyLookup() {
  const taxonomy = await getTaxonomy()
  return {
    lookup: buildTaxonomyLookup(taxonomy),
    priceContextFor: createTaxonomyPriceContextResolver(taxonomy),
  }
}

export async function fetchSavedAds(token: string): Promise<AccountFavoritesData> {
  const path = 'GetSavedAds'
  const { status, data } = await callUpstreamJson({
    method: 'GET',
    path,
    query: { token },
    schema: savedAdsResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('FAVORITE_FAILED', 502, true)
  }
  const { lookup, priceContextFor } = await taxonomyLookup()
  const items: AdSummary[] = normalizeSavedAds(data.values, lookup).map((ad) =>
    applyPricePlausibility(ad, priceContextFor(ad.categoryId, [ad.categoryName])),
  )
  return { items }
}

export async function addFavorite(token: string, adId: number): Promise<void> {
  await favoriteMutation(token, 'AddToFavorite', adId)
}

export async function removeFavorite(token: string, adId: number): Promise<void> {
  await favoriteMutation(token, 'RemoveFromFavorite', adId)
}

async function favoriteMutation(
  token: string,
  path: 'AddToFavorite' | 'RemoveFromFavorite',
  adId: number,
): Promise<void> {
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, id: String(adId) },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('FAVORITE_FAILED', 502, true)
  }
}

export async function fetchSavedSearches(token: string): Promise<AccountSavedSearchesData> {
  const path = 'GetSavedSearches'
  const { status, data } = await callUpstreamJson({
    method: 'GET',
    path,
    query: { token },
    schema: savedSearchesResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('SAVED_SEARCH_FAILED', 502, true)
  }
  return { items: normalizeSavedSearches(data.values) }
}

export async function addSavedSearch(
  token: string,
  queryString: string,
): Promise<AccountSavedSearch[]> {
  const path = 'AddToSaveSearch'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, queryString },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('SAVED_SEARCH_FAILED', 502, true)
  }
  // AddToSaveSearch returns only a status message; read back ids for sync.
  const refreshed = await fetchSavedSearches(token)
  return refreshed.items
}

export async function removeSavedSearch(token: string, searchId: number): Promise<void> {
  const path = 'RemoveFromSavedSearches'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, id: String(searchId) },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('SAVED_SEARCH_NOT_FOUND', 404, false)
  }
}

// ---------------------------------------------------------------------------
// W3 — messaging
// ---------------------------------------------------------------------------

export async function fetchMessages(token: string): Promise<AccountMessagesData> {
  const [received, posted, counts] = await Promise.all([
    callUpstreamJson({
      method: 'GET',
      path: 'GetMessagesForUser',
      query: { token },
      schema: messagesResponseSchema,
    }),
    callUpstreamJson({
      method: 'GET',
      path: 'GetPostedMessagesForUser',
      query: { token },
      schema: messagesResponseSchema,
    }),
    callUpstreamJson({
      method: 'GET',
      path: 'GetMessageCount',
      query: { token },
      schema: messageCountResponseSchema,
    }),
  ])
  assertAuthorized(received.status, received.data, 'GetMessagesForUser')
  assertAuthorized(posted.status, posted.data, 'GetPostedMessagesForUser')
  assertAuthorized(counts.status, counts.data, 'GetMessageCount')
  return normalizeMessagesData(
    received.data.values,
    posted.data.values,
    counts.data.newMessagesForUser == null &&
      counts.data.newPostedMessages == null &&
      counts.data.totalNewMessages == null
      ? null
      : {
          newMessagesForUser: counts.data.newMessagesForUser,
          newPostedMessages: counts.data.newPostedMessages,
          totalNewMessages: counts.data.totalNewMessages,
        },
  )
}

export interface ReplyInput {
  conversationId: string
  adId: number
  message: string
}

const CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/

export async function replyToConversation(token: string, input: ReplyInput): Promise<void> {
  if (!CONVERSATION_ID_PATTERN.test(input.conversationId)) {
    throw new AccountServiceError('MESSAGE_SEND_FAILED', 400, false)
  }
  const user = await fetchUserInfo(token)
  const path = 'ReplyToMessage'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: {
      token,
      conversationId: input.conversationId,
      message: input.message,
      adId: String(input.adId),
      name: user.name,
      phone: user.phone,
      email: user.email,
    },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('MESSAGE_SEND_FAILED', 400, false)
  }
}

export async function markConversationRead(
  token: string,
  conversationId: string,
): Promise<AccountMessageCounts> {
  if (!CONVERSATION_ID_PATTERN.test(conversationId)) {
    throw new AccountServiceError('MESSAGE_NOT_FOUND', 404, false)
  }
  const path = 'MarkAsRead'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, conversationId },
    schema: messageCountResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('MESSAGE_ACTION_FAILED', 404, false)
  }
  return {
    received: Math.max(0, data.newMessagesForUser ?? 0),
    posted: Math.max(0, data.newPostedMessages ?? 0),
    total: Math.max(0, data.totalNewMessages ?? 0),
  }
}

export async function deleteConversation(token: string, conversationId: string): Promise<void> {
  if (!CONVERSATION_ID_PATTERN.test(conversationId)) {
    throw new AccountServiceError('MESSAGE_NOT_FOUND', 404, false)
  }
  const path = 'DeleteConversation'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, conversationId },
    schema: simpleEnvelopeSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('MESSAGE_ACTION_FAILED', 404, false)
  }
}

// ---------------------------------------------------------------------------
// W4 — my ads + posting + uploads
// ---------------------------------------------------------------------------

export async function fetchMyAds(token: string, page = 1): Promise<AccountAdsData> {
  const safePage = Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1
  const path = 'MyAdsList'
  const [listResult, statsResult] = await Promise.all([
    callUpstreamJson({
      method: 'GET',
      path,
      query: { token, page: safePage },
      schema: myAdsResponseSchema,
    }),
    callUpstreamJson({
      method: 'GET',
      path: 'StatisticWidget',
      query: { token },
      schema: statsWidgetResponseSchema,
    }).catch(() => null),
  ])
  assertAuthorized(listResult.status, listResult.data, path)
  if (listResult.data.status === false) {
    logEnvelopeFailure(path, listResult.status, listResult.data)
    throw new AccountServiceError('MY_ADS_FAILED', 502, true)
  }
  const normalized = normalizeMyAds(
    {
      totalPages: listResult.data.totalPages,
      totalAds: listResult.data.totalAds,
      values: listResult.data.values as readonly RawMyAdRow[],
    },
    safePage,
  )
  let stats: AccountAdStats | null = null
  if (
    statsResult &&
    statsResult.data.status !== false &&
    statsResult.status < 400 &&
    statsResult.data.values.length > 0
  ) {
    stats = normalizeAdStats(statsResult.data.values[0])
  }
  return { ...normalized, stats }
}

export async function fetchPlaceAdForm(categoryId: number): Promise<AdFormSchema> {
  return cachedJson(`place-ad-form:v3:${categoryId}`, 3600, async () => {
    const path = 'GetPlaceAdForm'
    const { status, data } = await callUpstreamJson({
      method: 'GET',
      path,
      query: { catId: categoryId },
      schema: placeAdFormResponseSchema,
    })
    if (data.status === false || status >= 400 || data.values.length === 0) {
      throw new AccountServiceError('FORM_NOT_FOUND', 404, false)
    }
    return normalizePlaceAdForm(categoryId, data.values)
  })
}

export async function fetchAdForEdit(token: string, adId: number): Promise<AdEditRecord | null> {
  const path = 'GetAdForEdit'
  const { status, data } = await callUpstreamJson({
    method: 'GET',
    path,
    query: { id: adId, token },
    schema: adForEditResponseSchema,
  })
  assertAuthorized(status, data, path)
  if (data.status === false || data.values.length === 0) return null
  return normalizeAdForEdit(data.values[0]!)
}

export interface SaveAdInput {
  adId?: number
  categoryId: number
  values: AdFormValues
  newImages: string[]
  removedImages: string[]
  headfile: string | null
}

function sanitizeImageNames(names: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of names) {
    const name = raw.trim()
    if (!AD_IMAGE_NAME_PATTERN.test(name) || seen.has(name)) continue
    seen.add(name)
    out.push(name)
    if (out.length >= 12) break
  }
  return out
}

// No documented business code distinguishes profile verification from other rejections.
function requiresProfileVerification(message: string | null | undefined): boolean {
  const text = message?.slice(0, 1000).toLowerCase() ?? ''
  if (/e-?mail|е-?пошта|телефон|phone/u.test(text)) return false
  return (
    (/верифиц|верификац|verif/u.test(text) && /профил|profil|account/u.test(text)) ||
    /потребна е уплата|payment required|потребен е активен пакет|верификацијата е задолжителна/u.test(
      text,
    )
  )
}

export async function saveAd(token: string, input: SaveAdInput): Promise<{ adId: number }> {
  const schema = await fetchPlaceAdForm(input.categoryId)
  const taxonomy = await getTaxonomy()
  const errors = validateAdForm(input.values, schema, taxonomy.cities, 'en')
  if (Object.keys(errors).length > 0) {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, errors)
  }
  const newImages = sanitizeImageNames(input.newImages)
  const removedImages = sanitizeImageNames(input.removedImages)
  const headfile =
    input.headfile && AD_IMAGE_NAME_PATTERN.test(input.headfile) ? input.headfile : null
  const fields = adFormToUpstreamFields(input.values, schema, {
    newImages,
    removedImages,
    headfile,
  })
  const form: Record<string, string> = { token, ...fields }
  if (input.adId != null) form.adId = String(input.adId)
  const path = 'AddUpdateAd'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form,
    schema: addUpdateAdResponseSchema,
  })
  assertAuthorized(status, data, path)
  const createdId = data.values[0]?.adId
  const missingId = createdId == null || createdId <= 0
  if (
    input.adId == null &&
    (data.status === false || status >= 400 || missingId) &&
    (status === 402 || requiresProfileVerification(data.message))
  ) {
    throw new AccountServiceError('AD_VERIFICATION_REQUIRED', 422, false)
  }
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('AD_REJECTED', 422, false)
  }
  if (!missingId) return { adId: createdId }
  if (input.adId != null) return { adId: input.adId }
  throw new AccountServiceError('AD_UNCONFIRMED', 422, false)
}

export async function deleteAd(token: string, adId: number): Promise<void> {
  const path = 'DeleteAd'
  const { status, data } = await callUpstreamJson({
    method: 'POST',
    path,
    form: { token, id: String(adId) },
    schema: simpleEnvelopeSchema,
  })
  const message = (data.message ?? '').toLowerCase()
  const notFound = status === 401 && /оглас|не е пронајден|not found/.test(message)
  if (notFound) {
    throw new AccountServiceError('AD_NOT_FOUND', 404, false)
  }
  assertAuthorized(status, data, path)
  if (data.status === false || status >= 400) {
    logEnvelopeFailure(path, status, data)
    throw new AccountServiceError('AD_REJECTED', 400, false)
  }
}

function matchesImageSignature(mime: string, bytes: Uint8Array): boolean {
  if (mime === 'image/jpeg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (mime === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    )
  }
  if (mime === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    )
  }
  return false
}

export async function uploadAdImage(
  token: string,
  file: { bytes: Uint8Array; mime: string },
): Promise<{ name: string; previewUrl: string }> {
  const mime = file.mime.toLowerCase()
  const extension = UPLOAD_MIME[mime]
  if (!extension) throw new AccountServiceError('UPLOAD_FAILED', 422, false)
  if (file.bytes.byteLength === 0 || file.bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new AccountServiceError('UPLOAD_FAILED', 413, false)
  }
  if (!matchesImageSignature(mime, file.bytes)) {
    throw new AccountServiceError('UPLOAD_FAILED', 422, false)
  }
  const form = new FormData()
  form.append('token', token)
  form.append('type', '0')
  form.append(
    'file',
    new Blob([file.bytes as BlobPart], { type: mime }),
    `upload-${Date.now().toString(36)}.${extension}`,
  )
  const result = await uploadUpstreamImage(form)
  if (result.status === 401) {
    logEnvelopeFailure('apiUploadFiles', result.status, { status: false, errorCode: 2 })
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
  if (result.status !== 200) {
    logEnvelopeFailure('apiUploadFiles', result.status, { status: false })
    throw new AccountServiceError('UPLOAD_FAILED', 502, true)
  }
  const name = normalizeUploadFilename(result.text)
  if (!name) {
    console.error(
      JSON.stringify({ message: 'upload response invalid filename', path: 'apiUploadFiles' }),
    )
    throw new AccountServiceError('UPLOAD_FAILED', 502, true)
  }
  return { name, previewUrl: `https://reklama5.mk/photos/medium/${name}` }
}
