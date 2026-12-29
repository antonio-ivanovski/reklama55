import type {
  AccountAdsData,
  AccountFavoritesData,
  AccountMessageCounts,
  AccountMessagesData,
  AccountSavedSearchesData,
  AccountSellerIndexingResponse,
  AccountSessionState,
  AccountUser,
} from './account'
import type { AdEditRecord, AdFormSchema, AdFormValues } from './ad-form'
import type { Locale } from './domain'
import type { AlertInput, AlertPreferences, AlertState } from './notifications'

export const ACCOUNT_CSRF_HEADER = 'x-r5-csrf'
export const ACCOUNT_CSRF_VALUE = '1'
const ACCOUNT_API_PREFIX = '/api/v1/account'

export class AccountClientError extends Error {
  readonly code: string
  readonly status: number
  readonly retryable: boolean
  readonly fields?: Record<string, string>

  constructor(code: string, status: number, retryable: boolean, fields?: Record<string, string>) {
    super(code)
    this.name = 'AccountClientError'
    this.code = code
    this.status = status
    this.retryable = retryable
    if (fields) this.fields = fields
  }
}

export function accountErrorCode(error: unknown): string {
  if (error instanceof AccountClientError) return error.code
  return 'UNKNOWN_ERROR'
}

export function accountErrorFields(error: unknown): Record<string, string> {
  if (error instanceof AccountClientError && error.fields) return error.fields
  return {}
}

interface AccountRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  formData?: FormData
}

export async function accountFetch<T>(
  path: string,
  options: AccountRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (method !== 'GET') headers[ACCOUNT_CSRF_HEADER] = ACCOUNT_CSRF_VALUE
  let body: BodyInit | undefined
  if (options.formData) {
    body = options.formData
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  let response: Response
  try {
    response = await fetch(`${ACCOUNT_API_PREFIX}${path}`, {
      method,
      headers,
      body,
      credentials: 'same-origin',
    })
  } catch {
    throw new AccountClientError('NETWORK_ERROR', 0, true)
  }
  let payload: unknown = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  if (!response.ok) {
    const raw = payload as {
      error?: {
        code?: string
        message?: string
        retryable?: boolean
        fields?: Record<string, string>
      }
    } | null
    const code = raw?.error?.code ?? (response.status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR')
    if (code === 'SESSION_EXPIRED' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('r5:session-expired'))
    }
    throw new AccountClientError(
      code,
      response.status,
      raw?.error?.retryable ?? response.status >= 500,
      raw?.error?.fields,
    )
  }
  return payload as T
}

export const accountKeys = {
  all: ['account'] as const,
  session: ['account', 'session'] as const,
  messages: ['account', 'messages'] as const,
  notificationsRoot: ['account', 'notifications'] as const,
  notifications: (userId: number | null | undefined) =>
    [
      'account',
      'notifications',
      typeof userId === 'number' && Number.isSafeInteger(userId) ? userId : 'anonymous',
    ] as const,
  adsRoot: ['account', 'ads'] as const,
  ads: (page: number) => ['account', 'ads', page] as const,
  profileIndexing: ['account', 'profile-indexing'] as const,
  adForm: (categoryId: number) => ['account', 'ads', 'form', categoryId] as const,
  adEdit: (adId: number) => ['account', 'ads', adId, 'edit'] as const,
  upload: ['account', 'upload'] as const,
}

export interface AccountCredentials {
  email: string
  password: string
}

export interface RegisterPayload {
  name: string
  email: string
  password: string
  rePassword: string
  telephone: string
  city: number
}

export function fetchAccountSession(): Promise<AccountSessionState> {
  return accountFetch<AccountSessionState>('/me')
}

export function loginAccountRequest(payload: AccountCredentials): Promise<AccountSessionState> {
  return accountFetch<AccountSessionState>('/login', { method: 'POST', body: payload })
}

export function registerAccountRequest(payload: RegisterPayload): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/register', { method: 'POST', body: payload })
}

export function requestPasswordResetRequest(email: string): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/forgot-password', { method: 'POST', body: { email } })
}

export function resendVerificationRequest(email: string): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/resend-verification', { method: 'POST', body: { email } })
}

export function logoutAccountRequest(): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/logout', { method: 'POST' })
}

export function updateProfileRequest(
  payload: Record<string, unknown>,
): Promise<{ user: AccountUser }> {
  return accountFetch<{ user: AccountUser }>('/profile', { method: 'POST', body: payload })
}

export function changePasswordRequest(payload: {
  oldPassword: string
  newPassword: string
  reNewPassword: string
}): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/password', { method: 'POST', body: payload })
}

export function fetchFavoritesRequest(): Promise<AccountFavoritesData> {
  return accountFetch<AccountFavoritesData>('/favorites')
}

export function addFavoriteRequest(adId: number): Promise<{ ok: true; adId: number }> {
  return accountFetch<{ ok: true; adId: number }>('/favorites', {
    method: 'POST',
    body: { adId },
  })
}

export function removeFavoriteRequest(adId: number): Promise<{ ok: true; adId: number }> {
  return accountFetch<{ ok: true; adId: number }>(`/favorites/${adId}`, { method: 'DELETE' })
}

export function fetchSavedSearchesRequest(): Promise<AccountSavedSearchesData> {
  return accountFetch<AccountSavedSearchesData>('/saved-searches')
}

export function addSavedSearchRequest(queryString: string): Promise<AccountSavedSearchesData> {
  return accountFetch<AccountSavedSearchesData>('/saved-searches', {
    method: 'POST',
    body: { queryString },
  })
}

export function removeSavedSearchRequest(id: number): Promise<{ ok: true; id: number }> {
  return accountFetch<{ ok: true; id: number }>(`/saved-searches/${id}`, { method: 'DELETE' })
}

export function fetchMessagesRequest(): Promise<AccountMessagesData> {
  return accountFetch<AccountMessagesData>('/messages')
}

export function replyToMessageRequest(payload: {
  conversationId: string
  adId: number
  message: string
}): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/messages/reply', { method: 'POST', body: payload })
}

export function markConversationReadRequest(
  conversationId: string,
): Promise<{ counts: AccountMessageCounts }> {
  return accountFetch<{ counts: AccountMessageCounts }>(
    `/messages/${encodeURIComponent(conversationId)}/read`,
    { method: 'POST' },
  )
}

export function deleteConversationRequest(conversationId: string): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>(`/messages/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  })
}

export function fetchNotificationsRequest(): Promise<AlertState> {
  return accountFetch<AlertState>('/notifications')
}

export function subscribeAlertRequest(payload: {
  input: AlertInput
  locale: Locale
}): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/notifications', {
    method: 'POST',
    body: { action: 'subscribe', input: payload.input, locale: payload.locale },
  })
}

export function removeAlertRequest(id: string): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/notifications', {
    method: 'POST',
    body: { action: 'remove', id },
  })
}

export function updateAlertPreferencesRequest(payload: {
  preferences: AlertPreferences
  locale: Locale
}): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/notifications', {
    method: 'POST',
    body: { action: 'preferences', preferences: payload.preferences, locale: payload.locale },
  })
}

export function markAlertsReadRequest(id?: string): Promise<{ ok: true }> {
  return accountFetch<{ ok: true }>('/notifications', {
    method: 'POST',
    body: id === undefined ? { action: 'read' } : { action: 'read', id },
  })
}

export function fetchMyAdsRequest(page = 1): Promise<AccountAdsData> {
  return accountFetch<AccountAdsData>(`/ads?page=${page}`)
}

export function fetchProfileIndexingRequest(): Promise<AccountSellerIndexingResponse> {
  return accountFetch<AccountSellerIndexingResponse>('/profile/indexing')
}

export function setProfileIndexingRequest(
  enabled: boolean,
): Promise<AccountSellerIndexingResponse> {
  return accountFetch<AccountSellerIndexingResponse>('/profile/indexing', {
    method: 'POST',
    body: { enabled },
  })
}

export function fetchAdFormRequest(categoryId: number): Promise<{ schema: AdFormSchema }> {
  return accountFetch<{ schema: AdFormSchema }>(`/ads/form?catId=${categoryId}`)
}

export function fetchAdEditRequest(adId: number): Promise<{
  edit: AdEditRecord
  schema: AdFormSchema
}> {
  return accountFetch<{ edit: AdEditRecord; schema: AdFormSchema }>(`/ads/${adId}/edit`)
}

export interface SaveAdPayload {
  categoryId: number
  values: AdFormValues
  newImages: string[]
  removedImages: string[]
  headfile: string | null
}

export function createAdRequest(payload: SaveAdPayload): Promise<{ adId: number | null }> {
  return accountFetch<{ adId: number | null }>('/ads', { method: 'POST', body: payload })
}

export function updateAdRequest(
  adId: number,
  payload: SaveAdPayload,
): Promise<{ adId: number | null }> {
  return accountFetch<{ adId: number | null }>(`/ads/${adId}`, { method: 'PUT', body: payload })
}

export function deleteAdRequest(adId: number): Promise<{ ok: true; adId: number }> {
  return accountFetch<{ ok: true; adId: number }>(`/ads/${adId}`, { method: 'DELETE' })
}

export function uploadAdImageRequest(file: File): Promise<{ name: string; previewUrl: string }> {
  const form = new FormData()
  form.append('file', file)
  return accountFetch<{ name: string; previewUrl: string }>('/uploads', {
    method: 'POST',
    formData: form,
  })
}
