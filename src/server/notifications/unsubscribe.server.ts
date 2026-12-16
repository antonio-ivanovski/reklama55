import { Hono } from 'hono'

import type { Locale } from '#/lib/domain'
import { AccountConfigError } from '#/server/account-crypto.server'

import { deriveAlertKeyBytes } from './crypto.server'
import { cleanMultiline, escapeHtml, singleLine } from './html.server'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const TOKEN_VERSION = 'v1'
export const UNSUBSCRIBE_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000
export const UNSUBSCRIBE_PATH = '/api/notifications/unsubscribe'

export type UnsubscribeScope = 'sub' | 'all'

export interface UnsubscribeTokenPayload {
  v: 1
  scope: UnsubscribeScope
  uid: number
  sid?: string
  exp: number
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(value: string): Uint8Array | null {
  try {
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
    return bytes
  } catch {
    return null
  }
}

async function importTokenKey(env: Env): Promise<CryptoKey> {
  const raw = await deriveAlertKeyBytes(env, 'unsubscribe')
  return crypto.subtle.importKey(
    'raw',
    raw as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

async function signPayloadSegment(env: Env, version: string, segment: string): Promise<string> {
  const key = await importTokenKey(env)
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${version}.${segment}`))
  return bytesToBase64Url(new Uint8Array(signature))
}

function isValidUserId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isValidSubscriptionId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

async function createToken(
  env: Env,
  payload: Omit<UnsubscribeTokenPayload, 'v' | 'exp'>,
  now: number,
) {
  const full: UnsubscribeTokenPayload = {
    v: 1,
    ...payload,
    exp: now + UNSUBSCRIBE_TOKEN_TTL_MS,
  }
  const segment = bytesToBase64Url(encoder.encode(JSON.stringify(full)))
  const signature = await signPayloadSegment(env, TOKEN_VERSION, segment)
  return `${TOKEN_VERSION}.${segment}.${signature}`
}

export async function createSubscriptionUnsubscribeToken(
  env: Env,
  userId: number,
  subscriptionId: string,
  now = Date.now(),
): Promise<string> {
  if (!isValidUserId(userId) || !isValidSubscriptionId(subscriptionId)) {
    throw new TypeError('Invalid unsubscribe token subject')
  }
  return createToken(env, { scope: 'sub', uid: userId, sid: subscriptionId }, now)
}

export async function createAllUnsubscribeToken(
  env: Env,
  userId: number,
  now = Date.now(),
): Promise<string> {
  if (!isValidUserId(userId)) throw new TypeError('Invalid unsubscribe token subject')
  return createToken(env, { scope: 'all', uid: userId }, now)
}

export async function verifyUnsubscribeToken(
  env: Env,
  token: string,
  now = Date.now(),
): Promise<UnsubscribeTokenPayload | null> {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [version, segment, signaturePart] = parts
  if (version !== TOKEN_VERSION || !segment || !signaturePart) return null

  const signature = base64UrlToBytes(signaturePart)
  const payloadBytes = base64UrlToBytes(segment)
  if (!signature || !payloadBytes) return null

  let verified = false
  try {
    const key = await importTokenKey(env)
    verified = await crypto.subtle.verify(
      'HMAC',
      key,
      signature as BufferSource,
      encoder.encode(`${version}.${segment}`),
    )
  } catch {
    return null
  }
  if (!verified) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(decoder.decode(payloadBytes))
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const value = parsed as Record<string, unknown>
  if (value.v !== 1) return null
  if (value.scope !== 'sub' && value.scope !== 'all') return null
  if (!isValidUserId(value.uid)) return null
  if (typeof value.exp !== 'number' || !Number.isFinite(value.exp) || value.exp <= now) return null
  if (value.scope === 'sub' && !isValidSubscriptionId(value.sid)) return null
  if (value.scope === 'all' && value.sid !== undefined) return null
  return {
    v: 1,
    scope: value.scope,
    uid: value.uid,
    ...(typeof value.sid === 'string' ? { sid: value.sid } : {}),
    exp: value.exp,
  }
}

export function buildUnsubscribeUrl(siteUrl: string, token: string): string {
  const base = siteUrl.replace(/\/+$/, '')
  return `${base}${UNSUBSCRIBE_PATH}?token=${encodeURIComponent(token)}`
}

interface UnsubscribePreview {
  locale: Locale
  label: string | null
  alreadyDisabled: boolean
}

interface UnsubscribeUserRow {
  locale: string | null
  email_enabled: number | null
}

interface UnsubscribeSubscriptionRow {
  label: string
  email_enabled: number
  locale: string | null
}

function requireDb(env: Env): D1Database {
  const db = env.DB
  if (!db) throw new AccountConfigError('D1 DB binding is not configured')
  return db
}

function resolveLocale(raw: string | null | undefined): Locale {
  return raw === 'en' ? 'en' : 'mk'
}

export async function previewUnsubscribe(
  env: Env,
  payload: UnsubscribeTokenPayload,
): Promise<UnsubscribePreview | null> {
  const db = requireDb(env)
  if (payload.scope === 'sub') {
    if (!payload.sid) return null
    const row = await db
      .prepare(
        'SELECT s.label, s.email_enabled, u.locale FROM alert_subscriptions s LEFT JOIN alert_users u ON u.user_id = s.user_id WHERE s.id = ? AND s.user_id = ?',
      )
      .bind(payload.sid, payload.uid)
      .first<UnsubscribeSubscriptionRow>()
    if (!row) return null
    return {
      locale: resolveLocale(row.locale),
      label: row.label,
      alreadyDisabled: Number(row.email_enabled) === 0,
    }
  }
  const row = await db
    .prepare('SELECT locale, email_enabled FROM alert_users WHERE user_id = ?')
    .bind(payload.uid)
    .first<UnsubscribeUserRow>()
  if (!row) return null
  return {
    locale: resolveLocale(row.locale),
    label: null,
    alreadyDisabled: Number(row.email_enabled) === 0,
  }
}

export interface ApplyUnsubscribeResult {
  ok: true
  scope: UnsubscribeScope
  label: string | null
  locale: Locale
  alreadyDisabled: boolean
}

export async function applyUnsubscribe(
  env: Env,
  payload: UnsubscribeTokenPayload,
  now = Date.now(),
): Promise<ApplyUnsubscribeResult | { ok: false }> {
  const db = requireDb(env)
  const preview = await previewUnsubscribe(env, payload)
  if (!preview) return { ok: false }

  if (payload.scope === 'sub') {
    if (!payload.sid) return { ok: false }
    await db
      .prepare('UPDATE alert_subscriptions SET email_enabled = 0 WHERE id = ? AND user_id = ?')
      .bind(payload.sid, payload.uid)
      .run()
    await db
      .prepare(
        "UPDATE alert_events SET email_status = 'disabled' WHERE user_id = ? AND subscription_id = ? AND email_status = 'pending'",
      )
      .bind(payload.uid, payload.sid)
      .run()
    return {
      ok: true,
      scope: 'sub',
      label: preview.label,
      locale: preview.locale,
      alreadyDisabled: preview.alreadyDisabled,
    }
  }

  await db
    .prepare('UPDATE alert_users SET email_enabled = 0, updated_at = ? WHERE user_id = ?')
    .bind(now, payload.uid)
    .run()
  // The global switch pauses delivery without overwriting individual opt-outs.
  await db
    .prepare(
      "UPDATE alert_events SET email_status = 'disabled' WHERE user_id = ? AND email_status = 'pending'",
    )
    .bind(payload.uid)
    .run()
  return {
    ok: true,
    scope: 'all',
    label: null,
    locale: preview.locale,
    alreadyDisabled: preview.alreadyDisabled,
  }
}

interface UnsubscribeCopy {
  language: string
  confirmSubTitle: string
  confirmSubBody: (label: string) => string
  confirmAllTitle: string
  confirmAllBody: string
  confirmSubButton: string
  confirmAllButton: string
  successSubTitle: string
  successSubBody: (label: string) => string
  successAllTitle: string
  successAllBody: string
  alreadySub: string
  alreadyAll: string
  invalidTitle: string
  invalidBody: string
  inAppNote: string
}

const COPY: Record<Locale, UnsubscribeCopy> = {
  mk: {
    language: 'mk',
    confirmSubTitle: 'Исклучете го ова известување по е-пошта?',
    confirmSubBody: (label) =>
      `Ќе ги исклучите известувањата по е-пошта за „${label}“. Оваа одјава не ги менува поставките за известувања во апликацијата.`,
    confirmAllTitle: 'Исклучете ги сите известувања по е-пошта?',
    confirmAllBody:
      'Ќе ги исклучите сите известувања по е-пошта. Оваа одјава не ги менува поставките за известувања во апликацијата.',
    confirmSubButton: 'Исклучи известување по е-пошта',
    confirmAllButton: 'Исклучи ги сите по е-пошта',
    successSubTitle: 'Известувањето по е-пошта е исклучено',
    successSubBody: (label) =>
      `Известувањата по е-пошта за „${label}“ се исклучени. Оваа одјава не ги менува поставките за известувања во апликацијата.`,
    successAllTitle: 'Сите известувања по е-пошта се исклучени',
    successAllBody:
      'Сите известувања по е-пошта се исклучени. Оваа одјава не ги менува поставките за известувања во апликацијата.',
    alreadySub: 'Известувањата по е-пошта за ова известување веќе се исклучени.',
    alreadyAll: 'Известувањата по е-пошта веќе се исклучени.',
    invalidTitle: 'Неважечка врска',
    invalidBody: 'Оваа врска за исклучување не е важечка или е истечена.',
    inAppNote: 'Оваа одјава по е-пошта не ги менува поставките за известувања во апликацијата.',
  },
  en: {
    language: 'en',
    confirmSubTitle: 'Turn off email alerts for this notification?',
    confirmSubBody: (label) =>
      `Email alerts for “${label}” will be turned off. This does not change your in-app notification preferences.`,
    confirmAllTitle: 'Turn off all email alerts?',
    confirmAllBody:
      'All email alerts will be turned off. This does not change your in-app notification preferences.',
    confirmSubButton: 'Turn off email alerts',
    confirmAllButton: 'Turn off all email alerts',
    successSubTitle: 'Email alerts turned off',
    successSubBody: (label) =>
      `Email alerts for “${label}” are off. This does not change your in-app notification preferences.`,
    successAllTitle: 'All email alerts turned off',
    successAllBody:
      'All email alerts are off. This does not change your in-app notification preferences.',
    alreadySub: 'Email alerts for this notification were already off.',
    alreadyAll: 'Email alerts were already off.',
    invalidTitle: 'Invalid link',
    invalidBody: 'This unsubscribe link is invalid or has expired.',
    inAppNote: 'This email opt-out does not change your in-app notification preferences.',
  },
}

function pageHtml(options: {
  locale: Locale
  title: string
  body: string
  formActionHtml?: string
}): string {
  const copy = COPY[options.locale]
  return `<!doctype html>
<html lang="${copy.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(options.title)} · reklama55</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f5f5f2;color:#1c1c1a;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
<main style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4df;border-radius:16px;padding:28px;">
<p style="margin:0 0 18px;font-size:15px;font-weight:700;letter-spacing:-0.01em;">reklama55</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;">${escapeHtml(options.title)}</h1>
<div style="font-size:15px;line-height:1.55;color:#3c3c38;">${options.body}</div>
${options.formActionHtml ?? ''}
<p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#6a6a63;">${escapeHtml(copy.inAppNote)}</p>
</main>
</body>
</html>`
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

function renderInvalid(locale: Locale = 'en', status = 400): Response {
  const copy = COPY[locale]
  return htmlResponse(
    pageHtml({
      locale,
      title: copy.invalidTitle,
      body: `<p style="margin:0;">${escapeHtml(copy.invalidBody)}</p>`,
    }),
    status,
  )
}

function renderConfirmation(
  locale: Locale,
  payload: UnsubscribeTokenPayload,
  token: string,
  preview: UnsubscribePreview,
): Response {
  const copy = COPY[locale]
  const isSub = payload.scope === 'sub'
  const label = singleLine(preview.label ?? '', 120) || (locale === 'mk' ? 'Известување' : 'Alert')
  const title = isSub ? copy.confirmSubTitle : copy.confirmAllTitle
  const bodyText = isSub ? copy.confirmSubBody(label) : copy.confirmAllBody
  const button = isSub ? copy.confirmSubButton : copy.confirmAllButton
  const already = isSub ? copy.alreadySub : copy.alreadyAll
  const form = preview.alreadyDisabled
    ? `<p style="margin:14px 0 0;font-size:14px;color:#3c3c38;">${escapeHtml(already)}</p>`
    : `<form method="post" action="${UNSUBSCRIBE_PATH}" style="margin:20px 0 0;">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit" style="appearance:none;border:0;border-radius:999px;background:#1c1c1a;color:#ffffff;font:inherit;font-size:15px;font-weight:600;padding:11px 20px;cursor:pointer;">${escapeHtml(button)}</button>
</form>`
  return htmlResponse(
    pageHtml({
      locale,
      title,
      body: `<p style="margin:0;">${escapeHtml(bodyText)}</p>`,
      formActionHtml: form,
    }),
  )
}

function renderSuccess(locale: Locale, result: ApplyUnsubscribeResult): Response {
  const copy = COPY[locale]
  const isSub = result.scope === 'sub'
  const label =
    cleanMultiline(result.label ?? '', 120) || (locale === 'mk' ? 'Известување' : 'Alert')
  const title = isSub ? copy.successSubTitle : copy.successAllTitle
  const bodyText = isSub ? copy.successSubBody(label) : copy.successAllBody
  return htmlResponse(
    pageHtml({
      locale,
      title,
      body: `<p style="margin:0;">${escapeHtml(bodyText)}</p>`,
    }),
  )
}

const MAX_UNSUBSCRIBE_POST_BYTES = 4096

async function readLimitedBody(request: Request, maxBytes: number): Promise<string | null> {
  const contentLength = request.headers.get('content-length')
  if (contentLength !== null) {
    const declared = Number(contentLength)
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) return null
  }
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  async function readNext(): Promise<boolean> {
    const { done, value } = await reader.read()
    if (done) return true
    if (!value) return readNext()
    total += value.byteLength
    if (total > maxBytes) return false
    chunks.push(value)
    return readNext()
  }
  try {
    const complete = await readNext()
    if (!complete) {
      try {
        await reader.cancel()
      } catch {
        // Ignore cancellation failures while rejecting an oversized body.
      }
      return null
    }
  } catch {
    return null
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return decoder.decode(bytes)
}

async function readPostToken(request: Request): Promise<string | null> {
  const url = new URL(request.url)
  const queryToken = url.searchParams.get('token') ?? ''
  const contentType = (request.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const text = await readLimitedBody(request, MAX_UNSUBSCRIBE_POST_BYTES)
    if (text === null) return null
    try {
      const body = new URLSearchParams(text)
      const bodyToken = body.get('token')
      if (bodyToken) return bodyToken
    } catch {
      // Fall back to the signed query token (e.g. RFC 8058 one-click POST).
    }
  }
  return queryToken
}

export const unsubscribeApp = new Hono<{ Bindings: Env }>()

unsubscribeApp.get('/', async (c) => {
  const token = c.req.query('token') ?? ''
  const payload = await verifyUnsubscribeToken(c.env, token)
  if (!payload) return renderInvalid('en')
  const preview = await previewUnsubscribe(c.env, payload)
  if (!preview) return renderInvalid('en')
  return renderConfirmation(preview.locale, payload, token, preview)
})

unsubscribeApp.post('/', async (c) => {
  const token = await readPostToken(c.req.raw)
  if (token === null) return renderInvalid('en', 413)
  const payload = await verifyUnsubscribeToken(c.env, token)
  if (!payload) return renderInvalid('en')
  const result = await applyUnsubscribe(c.env, payload)
  if (!result.ok) return renderInvalid('en')
  return renderSuccess(result.locale, result)
})

unsubscribeApp.onError(() => {
  console.error(JSON.stringify({ message: 'unsubscribe route failed' }))
  return htmlResponse(
    pageHtml({
      locale: 'en',
      title: 'Something went wrong',
      body: '<p style="margin:0;">Please try again later.</p>',
    }),
    500,
  )
})
