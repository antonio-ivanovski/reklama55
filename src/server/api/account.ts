import { Hono, type Context } from 'hono'
import { z } from 'zod'

import type {
  AccountAdsData,
  AccountFavoritesData,
  AccountMessageCounts,
  AccountMessagesData,
  AccountSavedSearchesData,
  AccountSessionState,
} from '#/lib/account'
import {
  ACCOUNT_EMAIL_MAX,
  ACCOUNT_MESSAGE_MAX,
  ACCOUNT_NAME_MAX,
  ACCOUNT_PASSWORD_MAX,
  ACCOUNT_PASSWORD_MIN,
  isValidAccountEmail,
} from '#/lib/account'
import { AD_DRAFT_PHOTOS_MAX, AD_DRAFT_PHOTO_MAX_BYTES } from '#/lib/ad-drafting'
import { AD_IMAGE_NAME_PATTERN, type AdEditRecord, type AdFormSchema } from '#/lib/ad-form'
import { ALERT_LABEL_MAX } from '#/lib/notifications'
import {
  AccountConfigError,
  buildClearedSessionCookie,
  getSessionIdFromRequest,
  isSameOriginMutation,
} from '#/server/account-crypto.server'
import { readBoundedBytes, readBoundedText } from '#/server/request-body.server'
import {
  checkAgentRateLimit,
  checkAuthRateLimit,
  checkRateLimit,
  getClientIp,
  getRequestId,
  rateLimitExceededResponse,
  rateLimitKey,
  RATE_LIMIT_WINDOW_SECONDS,
  type AuthRateLimitScope,
} from '#/server/security.server'
import {
  clearedSessionCookie,
  createAccountSession,
  deleteAccountSessionByHash,
  deleteOtherAccountSessions,
  readAccountSession,
  type AccountSession,
} from '#/server/services/account-session.server'
import {
  AccountServiceError,
  addFavorite,
  addSavedSearch,
  changeAccountPassword,
  deleteAd,
  deleteConversation,
  fetchAdForEdit,
  fetchMessages,
  fetchMyAds,
  fetchPlaceAdForm,
  fetchSavedAds,
  fetchSavedSearches,
  fetchUserInfo,
  loginAccount,
  markConversationRead,
  registerAccount,
  removeFavorite,
  removeSavedSearch,
  replyToConversation,
  requestPasswordReset,
  resendEmailVerification,
  saveAd,
  updateUserProfile,
  uploadAdImage,
} from '#/server/services/account.server'
import { generateAdDraft, parseAdDraftFormData } from '#/server/services/ad-drafting.server'
import {
  getAlertState,
  markAlertsRead,
  removeAlertSubscription,
  subscribeAlert,
  updateAlertPreferences,
} from '#/server/services/notifications.server'
import { loadAdRecrawlStates, requestAdRecrawl } from '#/server/services/recrawl.server'
import { UpstreamError } from '#/server/upstream/client.server'

export type AccountAppEnv = {
  Bindings: Env
  Variables: { accountSession?: AccountSession; sessionRenewalCookie?: string }
}

const MAX_JSON_BODY_BYTES = 32 * 1024
const MAX_UPLOAD_REQUEST_BYTES = 7 * 1024 * 1024
const MAX_DRAFT_REQUEST_BYTES = AD_DRAFT_PHOTOS_MAX * AD_DRAFT_PHOTO_MAX_BYTES + 64 * 1024

const positiveInt = z.number().int().positive()

const loginBodySchema = z.object({
  email: z.string().trim().max(ACCOUNT_EMAIL_MAX).refine(isValidAccountEmail),
  password: z.string().min(1).max(ACCOUNT_PASSWORD_MAX),
})

const registerBodySchema = z
  .object({
    name: z.string().trim().min(2).max(ACCOUNT_NAME_MAX),
    email: z.string().trim().max(ACCOUNT_EMAIL_MAX).refine(isValidAccountEmail),
    password: z.string().min(ACCOUNT_PASSWORD_MIN).max(ACCOUNT_PASSWORD_MAX),
    rePassword: z.string().min(ACCOUNT_PASSWORD_MIN).max(ACCOUNT_PASSWORD_MAX),
    telephone: z.string().trim().min(5).max(30),
    city: positiveInt,
  })
  .refine((value) => value.password === value.rePassword, {
    path: ['rePassword'],
    message: 'Passwords do not match',
  })

const emailBodySchema = z.object({
  email: z.string().trim().max(ACCOUNT_EMAIL_MAX).refine(isValidAccountEmail),
})

const changePasswordBodySchema = z
  .object({
    oldPassword: z.string().min(1).max(ACCOUNT_PASSWORD_MAX),
    newPassword: z.string().min(ACCOUNT_PASSWORD_MIN).max(ACCOUNT_PASSWORD_MAX),
    reNewPassword: z.string().min(ACCOUNT_PASSWORD_MIN).max(ACCOUNT_PASSWORD_MAX),
  })
  .refine((value) => value.newPassword === value.reNewPassword, {
    path: ['reNewPassword'],
    message: 'Passwords do not match',
  })

const profileBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  displayName: z.string().max(120).optional(),
  description: z.string().max(1500).optional(),
  phone: z.string().trim().max(60),
  address: z.string().max(200).optional(),
  zipCode: z.string().max(20).optional(),
  website: z.string().max(300).optional(),
  facebook: z.string().max(300).optional(),
  instagram: z.string().max(120).optional(),
  youtube: z.string().max(300).optional(),
  tikTok: z.string().max(120).optional(),
  slogan: z.string().max(200).optional(),
  isCompany: z.boolean().optional(),
  onViber: z.boolean().optional(),
  onWhatsapp: z.boolean().optional(),
  cityId: positiveInt.nullable().optional(),
  municipalityId: positiveInt.nullable().optional(),
  latitude: z.number().finite().optional(),
  longitude: z.number().finite().optional(),
})

const adIdBodySchema = z.object({ adId: positiveInt })
const savedSearchBodySchema = z.object({
  queryString: z.string().trim().min(1).max(2000),
})
const replyBodySchema = z.object({
  conversationId: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/),
  adId: positiveInt,
  message: z.string().trim().min(1).max(ACCOUNT_MESSAGE_MAX),
})

const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
const localeSchema = z.enum(['mk', 'en'])

const alertInputSchema = z.object({
  kind: z.enum(['ad', 'search']),
  target: z.string().trim().min(1).max(2000),
  label: z.string().trim().min(1).max(ALERT_LABEL_MAX),
  mode: z.enum(['drop', 'change', 'target', 'added', 'search']),
  threshold: z.number().finite().positive().nullable().optional(),
  currency: z
    .string()
    .trim()
    .min(1)
    .max(8)
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-Z]{3}$/.test(value))
    .nullable()
    .optional(),
})

const alertPreferencesSchema = z.object({
  emailEnabled: z.boolean(),
  inAppEnabled: z.boolean(),
  immediate: z.boolean(),
})

const notificationsActionBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('subscribe'),
    input: alertInputSchema,
    locale: localeSchema,
  }),
  z.object({ action: z.literal('remove'), id: uuidSchema }),
  z.object({
    action: z.literal('preferences'),
    preferences: alertPreferencesSchema,
    locale: localeSchema,
  }),
  z.object({ action: z.literal('read'), id: uuidSchema.optional() }),
])

const adFormValuesSchema = z.object({
  adType: z.enum(['sell', 'buy']),
  isNew: z.boolean(),
  isTrade: z.boolean(),
  isSuggestPrice: z.boolean(),
  showDDV: z.boolean(),
  cargoReady: z.boolean(),
  adTitle: z.string().max(240),
  adDescription: z.string().max(8000),
  adPrice: z.string().max(24),
  adCurrency: z.enum(['MKD', 'EUR']),
  adYoutubeLink: z.string().max(500),
  adCity: positiveInt.nullable(),
  opstina: positiveInt.nullable(),
  lat: z.number().finite().nullable(),
  lng: z.number().finite().nullable(),
  properties: z.record(z.string().regex(/^f\d{1,6}$/), z.string().max(80)),
})

const saveAdBodySchema = z.object({
  categoryId: positiveInt,
  values: adFormValuesSchema,
  newImages: z.array(z.string().regex(AD_IMAGE_NAME_PATTERN)).max(12).default([]),
  removedImages: z.array(z.string().regex(AD_IMAGE_NAME_PATTERN)).max(12).default([]),
  headfile: z.string().regex(AD_IMAGE_NAME_PATTERN).nullable().default(null),
})

function jsonResponse(
  body: unknown,
  status: number,
  cookie?: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  const response = new Response(JSON.stringify(body), { status, headers })
  if (cookie) response.headers.append('Set-Cookie', cookie)
  return response
}

function errorBody(
  code: string,
  message: string,
  retryable: boolean,
  fields?: Record<string, string>,
): {
  error: { code: string; message: string; retryable: boolean; fields?: Record<string, string> }
} {
  return {
    error: {
      code,
      message,
      retryable,
      ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
    },
  }
}

const ACCOUNT_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Wrong email or password.',
  EMAIL_TAKEN: 'An account with that email already exists.',
  REGISTRATION_FAILED: 'Registration failed.',
  INVALID_CURRENT_PASSWORD: 'Current password is incorrect.',
  PASSWORD_CHANGE_FAILED: 'The password could not be changed.',
  PROFILE_UPDATE_FAILED: 'The profile could not be saved.',
  RESET_FAILED: 'The password reset request failed.',
  RESEND_FAILED: 'The verification email could not be sent.',
  VALIDATION_ERROR: 'Check the highlighted fields.',
  AD_NOT_FOUND: 'The listing was not found or was deleted.',
  RECRAWL_NOT_FOUND: 'The listing was not found or was deleted.',
  RECRAWL_ALREADY_OPEN: 'This listing is already in the review queue.',
  RECRAWL_COOLDOWN: 'This listing was requested recently. Try again later.',
  RECRAWL_LIMIT_REACHED: 'Too many listings from this account are waiting for review.',
  RECRAWL_QUEUE_FULL: 'The review queue is full. Try again later.',
  AD_REJECTED: 'The listing could not be saved.',
  AD_VERIFICATION_REQUIRED: 'Check profile verification on Reklama5 before posting.',
  AD_UNCONFIRMED: 'Publication was not confirmed. Check My ads before retrying.',
  FORM_NOT_FOUND: 'This category does not support the posting form.',
  MY_ADS_FAILED: 'Your listings could not be loaded.',
  FAVORITE_FAILED: 'Saved listings could not be synced.',
  SAVED_SEARCH_FAILED: 'Saved searches could not be synced.',
  SAVED_SEARCH_NOT_FOUND: 'The saved search was not found.',
  MESSAGE_NOT_FOUND: 'The conversation was not found.',
  MESSAGE_SEND_FAILED: 'The message could not be sent.',
  MESSAGE_ACTION_FAILED: 'The message action failed.',
  ALERT_LIMIT_REACHED: 'You have reached the alert limit for this type.',
  ALERT_NOT_FOUND: 'The alert was not found.',
  UPLOAD_FAILED: 'The image could not be uploaded.',
  REQUEST_TOO_LARGE: 'The request is too large.',
  AGENT_DISABLED: 'The assistant is disabled right now.',
  AGENT_NOT_CONFIGURED: 'The assistant is not configured.',
  AGENT_UNAVAILABLE: 'The assistant is temporarily unavailable. Try again.',
  ACCOUNTS_UNAVAILABLE: 'Accounts are not available right now.',
}

async function parseJsonBody<T>(c: Context<AccountAppEnv>, schema: z.ZodType<T>): Promise<T> {
  let text: string | null
  try {
    text = await readBoundedText(c.req.raw, MAX_JSON_BODY_BYTES)
  } catch {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false)
  }
  if (text === null) {
    throw new AccountServiceError('VALIDATION_ERROR', 413, false)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new AccountServiceError('VALIDATION_ERROR', 400, false)
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    const fields: Record<string, string> = {}
    for (const issue of parsed.error.issues.slice(0, 8)) {
      const key = issue.path.map(String).join('.') || 'form'
      if (!(key in fields)) fields[key] = 'Invalid value'
    }
    throw new AccountServiceError('VALIDATION_ERROR', 400, false, fields)
  }
  return parsed.data
}

function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) ? value : null
}

async function accountErrorResponse(c: Context<AccountAppEnv>, error: unknown): Promise<Response> {
  const session = c.get('accountSession')
  const requestId = getRequestId(c.req.raw)
  if (error instanceof AccountServiceError) {
    if (error.code === 'UNAUTHORIZED') {
      const cookie = clearedSessionCookie()
      if (session) {
        await deleteAccountSessionByHash(c.env, session.idHash).catch(() => undefined)
      }
      return jsonResponse(
        errorBody('SESSION_EXPIRED', 'Your session expired. Sign in again.', false),
        401,
        cookie,
      )
    }
    if (error.status >= 500) {
      console.error(
        JSON.stringify({
          message: 'account service error',
          requestId,
          path: c.req.path,
          code: error.code,
          status: error.status,
        }),
      )
    }
    return jsonResponse(
      errorBody(
        error.code,
        ACCOUNT_ERROR_MESSAGES[error.code] ?? 'Something went wrong.',
        error.retryable,
        error.fields,
      ),
      error.status,
    )
  }
  if (error instanceof AccountConfigError) {
    console.error(
      JSON.stringify({
        message: 'account config error',
        requestId,
        path: c.req.path,
      }),
    )
    return jsonResponse(
      errorBody('ACCOUNTS_UNAVAILABLE', 'Accounts are not available right now.', true),
      503,
    )
  }
  if (error instanceof UpstreamError) {
    const unavailable =
      error.code === 'UPSTREAM_BLOCKED' ||
      error.code === 'UPSTREAM_TIMEOUT' ||
      error.code === 'UPSTREAM_NETWORK'
    console.error(
      JSON.stringify({
        message: 'account upstream error',
        requestId,
        path: c.req.path,
        code: error.code,
        status: error.status,
      }),
    )
    return jsonResponse(
      errorBody(
        unavailable ? 'ACCOUNTS_UNAVAILABLE' : 'UPSTREAM_UNAVAILABLE',
        unavailable ? 'Accounts are not available right now.' : 'Upstream service error.',
        unavailable || error.retryable,
      ),
      unavailable ? 503 : 502,
    )
  }
  console.error(
    JSON.stringify({
      message: 'account route error',
      requestId,
      path: c.req.path,
      error: error instanceof Error ? error.name : 'unknown',
    }),
  )
  return jsonResponse(errorBody('INTERNAL_ERROR', 'Internal server error.', false), 500)
}

function accountHandler(
  handler: (c: Context<AccountAppEnv>) => Promise<Response>,
): (c: Context<AccountAppEnv>) => Promise<Response> {
  return async (c) => {
    try {
      return await handler(c)
    } catch (error) {
      return await accountErrorResponse(c, error)
    }
  }
}

async function loadAccountSession(c: Context<AccountAppEnv>): Promise<AccountSession | null> {
  const session = await readAccountSession(c.env, c.req.raw)
  if (session?.renewedCookie) {
    c.set('sessionRenewalCookie', session.renewedCookie)
  }
  return session
}

async function requireAccountSession(c: Context<AccountAppEnv>): Promise<AccountSession> {
  const session = await loadAccountSession(c)
  if (!session) {
    throw new AccountServiceError('UNAUTHORIZED', 401, false)
  }
  c.set('accountSession', session)
  return session
}

function rateLimitBucketForMutation(path: string): AuthRateLimitScope {
  if (path === '/uploads') return 'upload'
  if (path === '/ads/draft') return 'draft'
  if (/^\/ads\/[1-9]\d{0,9}\/recrawl$/.test(path)) return 'recrawl'
  if (path === '/login') return 'login'
  if (path === '/register') return 'register'
  if (path === '/forgot-password' || path === '/resend-verification' || path === '/password') {
    return 'password'
  }
  return 'write'
}

export const accountApp = new Hono<AccountAppEnv>()

accountApp.use('*', async (c, next) => {
  const method = c.req.method.toUpperCase()
  const path = c.req.path.replace(/^\/api\/v1\/account/, '') || '/'

  if (method === 'OPTIONS') {
    return jsonResponse(errorBody('METHOD_NOT_ALLOWED', 'Method not allowed.', false), 405)
  }

  if (method === 'GET') {
    const result = await checkRateLimit(
      c.env,
      rateLimitKey('account', getClientIp(c.req.raw)),
      getRequestId(c.req.raw),
    )
    if (!result.allowed) {
      return rateLimitExceededResponse(result.retryAfterSeconds ?? RATE_LIMIT_WINDOW_SECONDS)
    }
  } else {
    if (!isSameOriginMutation(c.req.raw)) {
      return jsonResponse(errorBody('CSRF_REJECTED', 'The request was rejected.', false), 403)
    }
    // Logout stays available even when a write budget is exhausted; it is
    // still protected by the same-origin + CSRF header checks above.
    if (path !== '/logout') {
      const scope = rateLimitBucketForMutation(path)
      const result = await checkAuthRateLimit(
        c.env,
        scope,
        getClientIp(c.req.raw),
        getRequestId(c.req.raw),
      )
      if (!result.allowed) {
        if (result.unavailable) {
          return jsonResponse(
            errorBody('ACCOUNTS_UNAVAILABLE', 'Accounts are not available right now.', true),
            503,
          )
        }
        return rateLimitExceededResponse(result.retryAfterSeconds ?? RATE_LIMIT_WINDOW_SECONDS)
      }
    }
  }

  await next()
  c.res.headers.set('Cache-Control', 'no-store')
  c.res.headers.set('X-Content-Type-Options', 'nosniff')
  const renewalCookie = c.get('sessionRenewalCookie')
  if (renewalCookie && c.res.status !== 401 && !c.res.headers.has('Set-Cookie')) {
    c.res.headers.append('Set-Cookie', renewalCookie)
  }
  return undefined
})

accountApp.get(
  '/me',
  accountHandler(async (c) => {
    const hadSessionCookie = getSessionIdFromRequest(c.req.raw) !== null
    const session = await loadAccountSession(c)
    if (!session) {
      const state: AccountSessionState = { authenticated: false, user: null }
      return jsonResponse(state, 200, hadSessionCookie ? clearedSessionCookie() : undefined)
    }
    c.set('accountSession', session)
    try {
      const user = await fetchUserInfo(session.token)
      return jsonResponse({ authenticated: true, user } satisfies AccountSessionState, 200)
    } catch (error) {
      if (error instanceof AccountServiceError && error.code === 'UNAUTHORIZED') {
        await deleteAccountSessionByHash(c.env, session.idHash).catch(() => undefined)
        const state: AccountSessionState = { authenticated: false, user: null }
        return jsonResponse(state, 200, clearedSessionCookie())
      }
      throw error
    }
  }),
)

accountApp.post(
  '/login',
  accountHandler(async (c) => {
    const body = await parseJsonBody(c, loginBodySchema)
    const result = await loginAccount(body.email, body.password)
    const session = await createAccountSession(c.env, {
      userId: result.userId,
      token: result.token,
    })
    return jsonResponse(
      { authenticated: true, user: result.user } satisfies AccountSessionState,
      200,
      session.setCookie,
    )
  }),
)

accountApp.post(
  '/register',
  accountHandler(async (c) => {
    const body = await parseJsonBody(c, registerBodySchema)
    await registerAccount({
      email: body.email,
      password: body.password,
      rePassword: body.rePassword,
      name: body.name,
      telephone: body.telephone,
      city: body.city,
    })
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.post(
  '/forgot-password',
  accountHandler(async (c) => {
    const body = await parseJsonBody(c, emailBodySchema)
    await requestPasswordReset(body.email)
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.post(
  '/resend-verification',
  accountHandler(async (c) => {
    const body = await parseJsonBody(c, emailBodySchema)
    await resendEmailVerification(body.email)
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.post(
  '/logout',
  accountHandler(async (c) => {
    const session = await readAccountSession(c.env, c.req.raw)
    if (session) {
      await deleteAccountSessionByHash(c.env, session.idHash).catch(() => undefined)
    }
    return jsonResponse({ ok: true }, 200, buildClearedSessionCookie())
  }),
)

accountApp.post(
  '/profile',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, profileBodySchema)
    const user = await updateUserProfile(session.token, body)
    return jsonResponse({ user }, 200)
  }),
)

accountApp.post(
  '/password',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, changePasswordBodySchema)
    await changeAccountPassword(
      session.token,
      body.oldPassword,
      body.newPassword,
      body.reNewPassword,
    )
    await deleteOtherAccountSessions(c.env, session.userId, session.idHash)
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.get(
  '/favorites',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const data: AccountFavoritesData = await fetchSavedAds(session.token)
    return jsonResponse(data, 200)
  }),
)

accountApp.post(
  '/favorites',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, adIdBodySchema)
    await addFavorite(session.token, body.adId)
    return jsonResponse({ ok: true, adId: body.adId }, 200)
  }),
)

accountApp.delete(
  '/favorites/:adId',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const adId = parsePositiveId(c.req.param('adId'))
    if (adId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    await removeFavorite(session.token, adId)
    return jsonResponse({ ok: true, adId }, 200)
  }),
)

accountApp.get(
  '/saved-searches',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const data: AccountSavedSearchesData = await fetchSavedSearches(session.token)
    return jsonResponse(data, 200)
  }),
)

accountApp.post(
  '/saved-searches',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, savedSearchBodySchema)
    const items = await addSavedSearch(session.token, body.queryString)
    return jsonResponse({ items } satisfies AccountSavedSearchesData, 200)
  }),
)

accountApp.delete(
  '/saved-searches/:id',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const id = parsePositiveId(c.req.param('id'))
    if (id == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    await removeSavedSearch(session.token, id)
    return jsonResponse({ ok: true, id }, 200)
  }),
)

accountApp.get(
  '/notifications',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const state = await getAlertState(c.env, session.token)
    return jsonResponse(state, 200)
  }),
)

accountApp.post(
  '/notifications',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, notificationsActionBodySchema)
    if (body.action === 'subscribe') {
      await subscribeAlert(c.env, session.token, body.input, body.locale)
    } else if (body.action === 'remove') {
      await removeAlertSubscription(c.env, session.token, body.id)
    } else if (body.action === 'preferences') {
      await updateAlertPreferences(c.env, session.token, body.preferences, body.locale)
    } else {
      await markAlertsRead(c.env, session.token, body.id)
    }
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.get(
  '/messages',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const data: AccountMessagesData = await fetchMessages(session.token)
    return jsonResponse(data, 200)
  }),
)

accountApp.post(
  '/messages/reply',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, replyBodySchema)
    await replyToConversation(session.token, body)
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.post(
  '/messages/:conversationId/read',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const counts: AccountMessageCounts = await markConversationRead(
      session.token,
      c.req.param('conversationId') ?? '',
    )
    return jsonResponse({ counts }, 200)
  }),
)

accountApp.delete(
  '/messages/:conversationId',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    await deleteConversation(session.token, c.req.param('conversationId') ?? '')
    return jsonResponse({ ok: true }, 200)
  }),
)

accountApp.get(
  '/ads',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const pageRaw = c.req.query('page')
    const page = pageRaw === undefined ? 1 : (parsePositiveId(pageRaw) ?? 1)
    const data: AccountAdsData = await fetchMyAds(session.token, page)
    const states = await loadAdRecrawlStates(
      c.env,
      data.items.map((item) => item.id),
      session.userId,
    )
    const items = data.items.map((item) => {
      const recrawl = states[item.id]
      return recrawl ? { ...item, recrawl } : item
    })
    return jsonResponse({ ...data, items }, 200)
  }),
)

accountApp.post(
  '/ads/:id/recrawl',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const adId = parsePositiveId(c.req.param('id'))
    if (adId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    const result = await requestAdRecrawl(
      c.env,
      { token: session.token, userId: session.userId },
      adId,
    )
    return jsonResponse(result, 200)
  }),
)

accountApp.get(
  '/ads/form',
  accountHandler(async (c) => {
    await requireAccountSession(c)
    const categoryId = parsePositiveId(c.req.query('catId'))
    if (categoryId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    const schema: AdFormSchema = await fetchPlaceAdForm(categoryId)
    return jsonResponse({ schema }, 200)
  }),
)

accountApp.get(
  '/ads/:id/edit',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const adId = parsePositiveId(c.req.param('id'))
    if (adId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    const edit: AdEditRecord | null = await fetchAdForEdit(session.token, adId)
    if (!edit) throw new AccountServiceError('AD_NOT_FOUND', 404, false)
    const schema = await fetchPlaceAdForm(edit.categoryId)
    return jsonResponse({ edit, schema }, 200)
  }),
)

accountApp.post(
  '/ads',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const body = await parseJsonBody(c, saveAdBodySchema)
    const result = await saveAd(session.token, body)
    return jsonResponse(result, 200)
  }),
)

accountApp.put(
  '/ads/:id',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const adId = parsePositiveId(c.req.param('id'))
    if (adId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    const body = await parseJsonBody(c, saveAdBodySchema)
    const result = await saveAd(session.token, { ...body, adId })
    return jsonResponse(result, 200)
  }),
)

accountApp.delete(
  '/ads/:id',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const adId = parsePositiveId(c.req.param('id'))
    if (adId == null) throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    await deleteAd(session.token, adId)
    return jsonResponse({ ok: true, adId }, 200)
  }),
)

accountApp.post(
  '/ads/draft',
  accountHandler(async (c) => {
    await requireAccountSession(c)
    const requestId = getRequestId(c.req.raw)
    const rate = await checkAgentRateLimit(c.env, getClientIp(c.req.raw), 'draft', requestId)
    if (!rate.allowed) {
      if (rate.unavailable) {
        throw new AccountServiceError('AGENT_UNAVAILABLE', 503, true)
      }
      return rateLimitExceededResponse(rate.retryAfterSeconds ?? RATE_LIMIT_WINDOW_SECONDS)
    }
    if (c.env.AGENT_ENABLED === 'false' || c.env.AGENT_ENABLED === '0') {
      throw new AccountServiceError('AGENT_DISABLED', 503, true)
    }
    const apiKey = c.env.OPENCODE_API_KEY?.trim()
    if (!apiKey) {
      throw new AccountServiceError('AGENT_NOT_CONFIGURED', 503, true)
    }
    const contentType = c.req.header('content-type') ?? ''
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    let bodyBytes: Uint8Array | null
    try {
      bodyBytes = await readBoundedBytes(c.req.raw, MAX_DRAFT_REQUEST_BYTES)
    } catch {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    if (bodyBytes === null) {
      throw new AccountServiceError('REQUEST_TOO_LARGE', 413, false)
    }
    let form: FormData
    try {
      form = await new Response(bodyBytes as unknown as BodyInit, {
        headers: { 'content-type': contentType },
      }).formData()
    } catch {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    const input = await parseAdDraftFormData(form)
    const options = {
      ...input,
      apiKey,
      exaKey: c.env.EXA_API_KEY?.trim(),
      origin: new URL(c.req.url).origin,
      abortSignal: c.req.raw.signal,
      requestId,
    }
    if (c.req.header('accept') === 'application/x-ndjson') {
      const cancel = new AbortController()
      const encoder = new TextEncoder()
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const emit = (event: unknown) => {
            if (!cancel.signal.aborted)
              controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
          }
          try {
            const suggestion = await generateAdDraft({
              ...options,
              abortSignal: AbortSignal.any([options.abortSignal, cancel.signal]),
              onProgress: (stage) => emit({ stage }),
            })
            emit({ suggestion })
          } catch (error) {
            emit({ error: error instanceof AccountServiceError ? error.code : 'AGENT_UNAVAILABLE' })
          } finally {
            if (!cancel.signal.aborted) controller.close()
          }
        },
        cancel() {
          cancel.abort()
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      })
    }
    const suggestion = await generateAdDraft(options)
    return jsonResponse(suggestion, 200)
  }),
)

accountApp.post(
  '/uploads',
  accountHandler(async (c) => {
    const session = await requireAccountSession(c)
    const contentType = c.req.header('content-type') ?? ''
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    let bodyBytes: Uint8Array | null
    try {
      bodyBytes = await readBoundedBytes(c.req.raw, MAX_UPLOAD_REQUEST_BYTES)
    } catch {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    if (bodyBytes === null) {
      throw new AccountServiceError('UPLOAD_FAILED', 413, false)
    }
    let form: FormData
    try {
      form = await new Response(bodyBytes as unknown as BodyInit, {
        headers: { 'content-type': contentType },
      }).formData()
    } catch {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    const file = form.get('file')
    if (!(file instanceof Blob)) {
      throw new AccountServiceError('VALIDATION_ERROR', 400, false)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const uploaded = await uploadAdImage(session.token, { bytes, mime: file.type || '' })
    return jsonResponse(uploaded, 200)
  }),
)
