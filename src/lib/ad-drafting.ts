import { z } from 'zod'

import { ACCOUNT_CSRF_HEADER, ACCOUNT_CSRF_VALUE, AccountClientError } from './account-client'
import type { AdFormValues } from './ad-form'
import type { Locale } from './domain'

export const AD_DRAFT_API_PATH = '/api/v1/account/ads/draft'
export const AD_DRAFT_PHOTOS_MAX = 3
export const AD_DRAFT_NOTE_MAX = 2000
export const AD_DRAFT_PHOTO_MAX_BYTES = 512 * 1024
export const AD_DRAFT_PHOTO_MIME = 'image/jpeg'

const questionSchema = z.object({
  kind: z.enum(['model', 'subject', 'included']),
  brand: z.string().max(80).optional(),
  choices: z.array(z.string().max(100)).max(6),
  models: z.array(z.string().max(100)).max(1000).optional(),
  carModelIds: z.array(z.string().max(12)).max(1000).optional(),
})
export type AdQuestion = z.infer<typeof questionSchema>
const progressSchema = z.enum(['identify', 'research', 'compose'])
export type AdProgress = z.infer<typeof progressSchema>

export interface AdDraftSuggestion {
  categoryId: number
  values: Partial<AdFormValues>
  photoFields: string[]
  questions?: AdQuestion[]
}

export interface AdDraftRequest {
  locale: Locale
  note: string
  photos: File[]
  signal: AbortSignal
  onProgress?: (stage: AdProgress) => void
  answers?: string
  appendCategory?: number
}

const adDraftValuesSchema = z
  .object({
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
    adCity: z.number().int().positive().nullable(),
    opstina: z.number().int().positive().nullable(),
    lat: z.number().finite().nullable(),
    lng: z.number().finite().nullable(),
    properties: z.record(z.string().regex(/^f\d{1,6}$/), z.string().max(80)),
  })
  .partial()

export const adDraftSuggestionSchema = z.object({
  categoryId: z.number().int().positive(),
  values: adDraftValuesSchema,
  photoFields: z.array(z.string().max(40)).max(64),
  questions: z.array(questionSchema).max(2).optional(),
})

async function readCreationStream(
  body: ReadableStream<Uint8Array>,
  notify?: AdDraftRequest['onProgress'],
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      pending += decoder.decode(value, { stream: true })
      if (pending.length > 256_000) break
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const event = z
          .object({
            stage: progressSchema.optional(),
            suggestion: adDraftSuggestionSchema.optional(),
            error: z.string().optional(),
          })
          .parse(JSON.parse(line))
        if (event.stage) notify?.(event.stage)
        if (event.suggestion) return event.suggestion
        if (event.error)
          throw new AccountClientError(
            event.error,
            event.error === 'FORM_NOT_FOUND' ? 422 : 502,
            event.error !== 'FORM_NOT_FOUND',
          )
      }
    }
    throw new AccountClientError('INVALID_RESPONSE', 502, true)
  } finally {
    reader.releaseLock()
  }
}

/** Normalizes a draft note (NFC, LF newlines, stripped control chars, trimmed). */
export function normalizeAdDraftNote(input: string): string {
  return (
    input
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      // oxlint-disable-next-line no-control-regex -- Strip non-printing controls but preserve line breaks.
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .trim()
  )
}

export function adDraftNoteLength(note: string): number {
  return Array.from(note).length
}

function readUint16(bytes: Uint8Array, offset: number): number | null {
  const hi = bytes[offset]
  const lo = bytes[offset + 1]
  if (hi === undefined || lo === undefined) return null
  return (hi << 8) | lo
}

function scanJpegAfterSos(bytes: Uint8Array, start: number, sawFrame: boolean): boolean {
  if (!sawFrame) return false
  let index = start
  while (index < bytes.byteLength) {
    const byte = bytes[index]
    if (byte !== 0xff) {
      index += 1
      continue
    }
    let markerIndex = index + 1
    while (markerIndex < bytes.byteLength && bytes[markerIndex] === 0xff) markerIndex += 1
    if (markerIndex >= bytes.byteLength) return false
    const marker = bytes[markerIndex]
    if (marker === undefined) return false
    if (marker === 0x00) {
      index = markerIndex + 1
      continue
    }
    if (marker >= 0xd0 && marker <= 0xd7) {
      index = markerIndex + 1
      continue
    }
    if (marker === 0xd9) return markerIndex === bytes.byteLength - 1
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) return false
    if (marker === 0xd8) return false
    const length = readUint16(bytes, markerIndex + 1)
    if (length === null || length < 2) return false
    const next = markerIndex + 1 + length
    if (next > bytes.byteLength) return false
    index = next
  }
  return false
}

/**
 * Structural JPEG check used by both the client and the server. Photos must be
 * baseline/progressive JPEGs with no EXIF/XMP/IPTC/ICC/comment metadata and no
 * embedded APP0 thumbnail; only a plain JFIF header is allowed before the scan.
 */
export function isMetadataFreeJpeg(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4) return false
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return false
  let offset = 2
  let sawFrame = false
  while (offset < bytes.byteLength) {
    const markerStart = bytes[offset]
    if (markerStart !== 0xff) return false
    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1
    if (offset >= bytes.byteLength) return false
    const marker = bytes[offset]
    offset += 1
    if (marker === undefined || marker === 0x00) return false
    if (marker === 0xd8) return false
    if (marker === 0xd9) return false
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    const length = readUint16(bytes, offset)
    if (length === null || length < 2) return false
    const payloadStart = offset + 2
    const payloadEnd = offset + length
    if (payloadEnd > bytes.byteLength) return false
    if (marker === 0xe0) {
      const payloadLength = length - 2
      if (payloadLength !== 14) return false
      const jfif = [0x4a, 0x46, 0x49, 0x46, 0x00]
      for (let index = 0; index < jfif.length; index += 1) {
        if (bytes[payloadStart + index] !== jfif[index]) return false
      }
      if (bytes[payloadStart + 12] !== 0 || bytes[payloadStart + 13] !== 0) return false
    } else if (marker >= 0xe1 && marker <= 0xef) {
      return false
    } else if (marker === 0xfe) {
      return false
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      sawFrame = true
    }
    if (marker === 0xda) return scanJpegAfterSos(bytes, payloadEnd, sawFrame)
    offset = payloadEnd
  }
  return false
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<Blob>
  return (
    typeof candidate.arrayBuffer === 'function' &&
    typeof candidate.size === 'number' &&
    typeof candidate.type === 'string'
  )
}

function validationError(): AccountClientError {
  return new AccountClientError('VALIDATION_ERROR', 400, false)
}

function throwIfAborted(signal: AbortSignal): void {
  if (!signal?.aborted) return
  if (signal.reason instanceof Error) throw signal.reason
  throw new DOMException('The operation was aborted.', 'AbortError')
}

/**
 * Requests a posting draft suggestion from the authenticated account BFF.
 * Photos must be 0-3 metadata-free JPEG files up to 512 KiB each; the note is
 * capped at 2000 characters. Request bodies are built with neutral filenames
 * so local file names are never sent.
 */
export async function requestAdDraft({
  locale,
  note,
  photos,
  signal,
  onProgress,
  answers,
  appendCategory,
}: AdDraftRequest): Promise<AdDraftSuggestion> {
  if (locale !== 'mk' && locale !== 'en') throw validationError()
  if (typeof note !== 'string') throw validationError()
  const normalizedNote = normalizeAdDraftNote(note)
  if (adDraftNoteLength(normalizedNote) > AD_DRAFT_NOTE_MAX) throw validationError()
  if (!Array.isArray(photos) || photos.length > AD_DRAFT_PHOTOS_MAX) throw validationError()
  if (normalizedNote.length === 0 && photos.length === 0) throw validationError()
  throwIfAborted(signal)

  const prepared: Uint8Array<ArrayBuffer>[] = []
  for (const photo of photos) {
    if (!isBlobLike(photo)) throw validationError()
    if (photo.type.toLowerCase() !== AD_DRAFT_PHOTO_MIME) throw validationError()
    if (photo.size <= 0 || photo.size > AD_DRAFT_PHOTO_MAX_BYTES) throw validationError()
    let bytes: Uint8Array<ArrayBuffer>
    try {
      bytes = new Uint8Array(await photo.arrayBuffer())
    } catch {
      throw validationError()
    }
    if (
      bytes.byteLength === 0 ||
      bytes.byteLength > AD_DRAFT_PHOTO_MAX_BYTES ||
      !isMetadataFreeJpeg(bytes)
    ) {
      throw validationError()
    }
    prepared.push(bytes)
  }
  throwIfAborted(signal)

  const form = new FormData()
  form.append('locale', locale)
  form.append('note', normalizedNote)
  if (answers) form.append('answers', answers)
  if (appendCategory) form.append('append', String(appendCategory))
  prepared.forEach((bytes, index) => {
    const filename = `photo-${index + 1}.jpg`
    const part =
      typeof File !== 'undefined'
        ? new File([bytes], filename, { type: AD_DRAFT_PHOTO_MIME })
        : new Blob([bytes], { type: AD_DRAFT_PHOTO_MIME })
    form.append('photos', part)
  })

  let response: Response
  try {
    response = await fetch(AD_DRAFT_API_PATH, {
      method: 'POST',
      headers: {
        Accept: onProgress ? 'application/x-ndjson' : 'application/json',
        [ACCOUNT_CSRF_HEADER]: ACCOUNT_CSRF_VALUE,
      },
      body: form,
      credentials: 'same-origin',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AccountClientError('NETWORK_ERROR', 0, true)
  }

  if (
    response.ok &&
    response.body &&
    response.headers.get('content-type')?.includes('application/x-ndjson')
  ) {
    return readCreationStream(response.body, onProgress)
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
  const parsed = adDraftSuggestionSchema.safeParse(payload)
  if (!parsed.success) {
    throw new AccountClientError('INVALID_RESPONSE', response.status, true)
  }
  return parsed.data
}
