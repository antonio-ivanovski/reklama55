import type { AdDetail } from '#/lib/domain'
import { sanitizeImageUrl } from '#/server/upstream/normalize'

export const OG_PHOTO_TIMEOUT_MS = 1500
export const OG_PHOTO_MAX_BYTES = 3 * 1024 * 1024

const ALLOWED_PHOTO_HOSTS = ['reklama5.mk', 'r5.mk'] as const
const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/png'])
const MAX_PHOTO_CANDIDATES = 5

export interface OgPhotoAsset {
  bytes: Uint8Array
  mime: 'image/jpeg' | 'image/png'
  dataUri: string
}

function isAllowedPhotoHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return ALLOWED_PHOTO_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
}

/**
 * Strict allowlist check for ad photos fetched server-side: HTTPS only on
 * Reklama5 or r5.mk (and subdomains), no credentials, no non-default port and
 * no control characters. Reuses `sanitizeImageUrl` so URL normalization matches
 * the rest of the app.
 */
function hasUnsafeUrlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x20 || code === 0x7f) return true
  }
  return /\s/.test(value)
}

export function sanitizeOgPhotoUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? '').trim()
  if (!value) return null
  if (hasUnsafeUrlChars(value)) return null
  if (!value.startsWith('https://')) return null
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  if (parsed.port && parsed.port !== '443') return null
  if (!isAllowedPhotoHost(parsed.hostname)) return null
  const sanitized = sanitizeImageUrl(value, 'big')
  if (!sanitized || !sanitized.startsWith('https://')) return null
  return sanitized
}

/** Picks the first safe photo URL from normalized ad images, then imageUrl. */
export function pickAdPhotoUrl(ad: Pick<AdDetail, 'images' | 'imageUrl'>): string | null {
  const candidates: string[] = []
  for (const image of ad.images.slice(0, MAX_PHOTO_CANDIDATES)) candidates.push(image.big)
  if (ad.imageUrl) candidates.push(ad.imageUrl)
  for (const candidate of candidates) {
    const safe = sanitizeOgPhotoUrl(candidate)
    if (safe) return safe
  }
  return null
}

export function normalizePhotoMime(contentType: string | null | undefined): string | null {
  if (!contentType) return null
  const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? ''
  return ALLOWED_PHOTO_MIMES.has(mime) ? mime : null
}

export function sniffImageMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 8) {
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    if (isPng) return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  return null
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize))
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function photoDataUri(bytes: Uint8Array, mime: 'image/jpeg' | 'image/png'): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer())
    return buffer.byteLength <= maxBytes ? buffer : null
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return null
      }
      chunks.push(value)
    }
  } catch {
    await reader.cancel().catch(() => undefined)
    return null
  }
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

export type OgPhotoFetch = (input: string, init?: RequestInit) => Promise<Response>

export interface FetchOgPhotoOptions {
  fetchImpl?: OgPhotoFetch
  timeoutMs?: number
  maxBytes?: number
}

/**
 * Fetches one allowlisted ad photo with manual redirects, a short timeout and
 * a bounded body. Only JPEG/PNG bytes are accepted; every failure returns null
 * so callers render the category-tone no-photo layout instead.
 */
export async function fetchOgPhoto(
  url: string,
  options: FetchOgPhotoOptions = {},
): Promise<OgPhotoAsset | null> {
  const safeUrl = sanitizeOgPhotoUrl(url)
  if (!safeUrl) return null
  const fetchImpl: OgPhotoFetch = options.fetchImpl ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? OG_PHOTO_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? OG_PHOTO_MAX_BYTES

  let response: Response
  try {
    response = await fetchImpl(safeUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'image/jpeg,image/png',
        'User-Agent': 'Reklama5App/2',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    return null
  }

  if (response.type === 'opaqueredirect' || !response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  const headerMime = normalizePhotoMime(response.headers.get('content-type'))
  if (!headerMime) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  const lengthHeader = response.headers.get('content-length')
  if (lengthHeader) {
    const declared = Number(lengthHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => undefined)
      return null
    }
  }

  let bytes: Uint8Array | null
  try {
    bytes = await readBoundedBody(response, maxBytes)
  } catch {
    return null
  }
  if (!bytes || bytes.byteLength === 0) return null
  const sniffed = sniffImageMime(bytes)
  if (!sniffed || sniffed !== headerMime) return null
  return {
    bytes,
    mime: sniffed,
    dataUri: photoDataUri(bytes, sniffed),
  }
}
