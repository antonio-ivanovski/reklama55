/**
 * Session primitives for the same-origin account BFF.
 *
 * - Session ids are 256-bit random base64url values stored in an
 *   `__Host-r5_session` cookie; only their SHA-256 hash is persisted in D1.
 * - Upstream Reklama5 tokens are encrypted at rest with AES-GCM using
 *   `SESSION_ENCRYPTION_KEY` when configured, or a key derived (SHA-256 with
 *   domain separation) from the existing server-only `UPSTREAM_PROXY_TOKEN`
 *   secret. Clear text tokens never touch D1, logs, or HTML.
 */

export const SESSION_COOKIE_NAME = '__Host-r5_session'
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60
export const SESSION_ABSOLUTE_TTL_SECONDS = 30 * 24 * 60 * 60
const SESSION_RENEW_WINDOW_MS = (SESSION_TTL_SECONDS * 1000) / 2
const CSRF_HEADER = 'x-r5-csrf'
const CSRF_HEADER_VALUE = '1'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export class AccountConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AccountConfigError'
  }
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

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function randomSessionId(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return bytesToBase64Url(bytes)
}

export async function hashSessionId(sessionId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(sessionId))
  return bytesToHex(new Uint8Array(digest))
}

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return new Uint8Array(digest)
}

function decodeConfiguredKey(raw: string): Uint8Array {
  const trimmed = raw.trim()
  if (!trimmed) return new Uint8Array()
  // Accept base64/base64url 32-byte keys first, otherwise hash any strong secret.
  const decoded = base64UrlToBytes(trimmed)
  if (decoded && decoded.length === 32) return decoded
  return encoder.encode(trimmed)
}

async function resolveKeyBytes(env: Env): Promise<Uint8Array> {
  const explicit = (env as Env & { SESSION_ENCRYPTION_KEY?: string }).SESSION_ENCRYPTION_KEY
  if (typeof explicit === 'string' && explicit.trim().length >= 16) {
    const bytes = decodeConfiguredKey(explicit)
    return bytes.length === 32 ? bytes : sha256Bytes(`reklama55-session-key:v1:${explicit}`)
  }
  const fallback = env.UPSTREAM_PROXY_TOKEN
  if (typeof fallback === 'string' && fallback.trim().length >= 8) {
    return sha256Bytes(`reklama55-session-key:v1:${fallback}`)
  }
  throw new AccountConfigError('Session encryption key is not configured')
}

async function importAesKey(env: Env): Promise<CryptoKey> {
  const raw = await resolveKeyBytes(env)
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

export async function encryptSessionToken(token: string, env: Env): Promise<string> {
  const key = await importAesKey(env)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(token),
  )
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`
}

export async function decryptSessionToken(packed: string, env: Env): Promise<string | null> {
  const [ivPart, cipherPart] = packed.split('.')
  const iv = ivPart ? base64UrlToBytes(ivPart) : null
  const ciphertext = cipherPart ? base64UrlToBytes(cipherPart) : null
  if (!iv || iv.length !== 12 || !ciphertext || ciphertext.length < 16) return null
  try {
    const key = await importAesKey(env)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    )
    const token = decoder.decode(plain)
    return token || null
  } catch {
    return null
  }
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const trimmed = part.trim()
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    if (trimmed.slice(0, separator) !== name) continue
    const value = trimmed.slice(separator + 1)
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return null
}

export function getSessionIdFromRequest(request: Request): string | null {
  const value = readCookie(request, SESSION_COOKIE_NAME)?.trim() ?? ''
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(value)) return null
  return value
}

export function buildSessionCookie(sessionId: string): string {
  return `${SESSION_COOKIE_NAME}=${sessionId}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`
}

export function buildClearedSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`
}

export function shouldRenewSession(expiresAt: number, now = Date.now()): boolean {
  return expiresAt - now < SESSION_RENEW_WINDOW_MS
}

export function isMutationMethod(method: string): boolean {
  const upper = method.toUpperCase()
  return upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE'
}

/**
 * CSRF guard for cookie-authenticated mutations: strict same-origin `Origin`
 * plus the custom `x-r5-csrf: 1` header (cross-site forms cannot set either).
 */
export function isSameOriginMutation(request: Request): boolean {
  if (!isMutationMethod(request.method)) return true
  if (request.headers.get(CSRF_HEADER) !== CSRF_HEADER_VALUE) return false
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(request.url).origin
  } catch {
    return false
  }
}

export function csrfHeader(): { name: string; value: string } {
  return { name: CSRF_HEADER, value: CSRF_HEADER_VALUE }
}
