import { AccountConfigError } from '#/server/account-crypto.server'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

type KeyPurpose = 'recipient' | 'unsubscribe'

const KEY_DOMAINS: Record<KeyPurpose, string> = {
  recipient: 'reklama55-alert-recipient-key:v1',
  unsubscribe: 'reklama55-alert-unsubscribe-key:v1',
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

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return new Uint8Array(digest)
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function resolveServerKeyMaterial(env: Env): string {
  const explicit = (env as Env & { SESSION_ENCRYPTION_KEY?: string }).SESSION_ENCRYPTION_KEY
  if (typeof explicit === 'string' && explicit.trim().length >= 16) return explicit.trim()
  const fallback = env.UPSTREAM_PROXY_TOKEN
  if (typeof fallback === 'string' && fallback.trim().length >= 8) return fallback.trim()
  throw new AccountConfigError('Alert encryption key is not configured')
}

/**
 * Derives an alert-specific key from the server key material (explicit session key
 * or the upstream proxy token) with domain separation so alert keys never match
 * the account session token key.
 */
export async function deriveAlertKeyBytes(env: Env, purpose: KeyPurpose): Promise<Uint8Array> {
  const material = resolveServerKeyMaterial(env)
  return sha256Bytes(`${KEY_DOMAINS[purpose]}:${material}`)
}

async function importRecipientKey(env: Env): Promise<CryptoKey> {
  const raw = await deriveAlertKeyBytes(env, 'recipient')
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

/** Normalizes a recipient address for suppression hashing. */
export function normalizeRecipient(email: string): string {
  return email.trim().toLowerCase()
}

export async function hashRecipientAddress(email: string): Promise<string> {
  return bytesToHex(await sha256Bytes(normalizeRecipient(email)))
}

/** Encrypts an alert recipient address for storage in D1 (AES-GCM, random IV). */
export async function encryptRecipient(env: Env, email: string): Promise<string> {
  const trimmed = email.trim()
  if (!trimmed) throw new TypeError('Recipient email is required')
  const key = await importRecipientKey(env)
  const iv = new Uint8Array(12)
  crypto.getRandomValues(iv)
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(trimmed),
  )
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`
}

export async function decryptRecipient(env: Env, packed: string): Promise<string | null> {
  const [ivPart, cipherPart] = packed.split('.')
  const iv = ivPart ? base64UrlToBytes(ivPart) : null
  const ciphertext = cipherPart ? base64UrlToBytes(cipherPart) : null
  if (!iv || iv.length !== 12 || !ciphertext || ciphertext.length < 16) return null
  try {
    const key = await importRecipientKey(env)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    )
    const email = decoder.decode(plain).trim()
    return email || null
  } catch {
    return null
  }
}
