import type { Locale } from '#/lib/domain'

export const AD_PHOTO_MAX_INPUT_BYTES = 40 * 1024 * 1024
export const AD_PHOTO_MAX_UPLOAD_BYTES = 6 * 1024 * 1024
export const AD_PHOTO_MAX_THUMBNAIL_BYTES = 512 * 1024
export const AD_PHOTO_MAX_SOURCE_SIDE = 12_000
export const AD_PHOTO_MAX_SOURCE_PIXELS = 50_000_000
export const AD_PHOTO_MAX_OUTPUT_SIDE = 2560
export const AD_PHOTO_THUMBNAIL_SIDE = 640

export type AdPhotoInputKind = 'jpeg' | 'png' | 'webp' | 'heic'
export type AdPhotoKind = AdPhotoInputKind | 'unsupported'

export type AdPhotoErrorCode =
  | 'empty_file'
  | 'input_too_large'
  | 'unsupported_type'
  | 'decode_failed'
  | 'heic_decode_failed'
  | 'dimensions_too_large'
  | 'encode_failed'
  | 'output_too_large'

export class AdPhotoError extends Error {
  readonly code: AdPhotoErrorCode

  constructor(code: AdPhotoErrorCode, options?: { cause?: unknown }) {
    super(code, options)
    this.name = 'AdPhotoError'
    this.code = code
  }
}

export function adPhotoErrorMessage(code: AdPhotoErrorCode, locale: Locale): string {
  const mk = locale === 'mk'
  switch (code) {
    case 'empty_file':
      return mk
        ? 'Оваа датотека е празна. Избери друга слика.'
        : 'This file is empty. Choose another photo.'
    case 'input_too_large':
      return mk
        ? 'Сликата е преголема за подготовка (најмногу 40 MB). Намали ја или извези ја како JPG.'
        : 'This photo is too large to prepare (max 40 MB). Resize it or export it as JPG.'
    case 'unsupported_type':
      return mk
        ? 'Овој тип не е поддржан. Дозволени се JPG, PNG, WebP, HEIC и HEIF.'
        : 'This file type is not supported. Use JPG, PNG, WebP, HEIC or HEIF.'
    case 'decode_failed':
      return mk
        ? 'Сликата не може да се прочита. Пробај да ја извезеш како JPG.'
        : 'The photo could not be read. Try exporting it as JPG.'
    case 'heic_decode_failed':
      return mk
        ? 'HEIC сликата не може да се претвори во JPG. Пробај да ја извезеш како JPG од твојот уред.'
        : 'The HEIC photo could not be converted to JPG. Try exporting it as JPG on your device.'
    case 'dimensions_too_large':
      return mk
        ? 'Сликата има премногу големи димензии (најмногу 50 MP). Намали ја и пробај повторно.'
        : 'The photo dimensions are too large (max 50 MP). Resize it and try again.'
    case 'encode_failed':
      return mk
        ? 'Сликата не може да се подготви. Пробај повторно.'
        : 'The photo could not be prepared. Try again.'
    case 'output_too_large':
      return mk
        ? 'Сликата не може да се намали доволно за прикачување. Намали ја резолуцијата и пробај повторно.'
        : 'The photo could not be compressed enough for upload. Lower its resolution and try again.'
    default:
      return mk
        ? 'Сликата не може да се подготви. Пробај повторно.'
        : 'The photo could not be prepared. Try again.'
  }
}

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs'])
const HEIF_BRANDS = new Set(['mif1', 'msf1'])
const AVIF_BRANDS = new Set(['avif', 'avis'])
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/x-heic',
  'image/x-heif',
])
const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/x-heic',
  'image/x-heif',
])
const JPEG_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/pjpeg'])
const HEIC_EXTENSIONS = new Set(['heic', 'heif'])
const JPEG_EXTENSIONS = new Set(['jpg', 'jpeg'])

function readUint32Be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) * 0x1000000 +
      ((bytes[offset + 1] ?? 0) << 16) +
      ((bytes[offset + 2] ?? 0) << 8) +
      (bytes[offset + 3] ?? 0)) >>>
    0
  )
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let result = ''
  for (let index = start; index < end && index < bytes.length; index += 1) {
    result += String.fromCharCode(bytes[index] ?? 0)
  }
  return result
}

function hasAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

function isHeicContainer(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || !hasAscii(bytes, 4, 'ftyp')) return false
  const boxSize = readUint32Be(bytes, 0)
  const limit = Math.min(bytes.length, boxSize >= 12 ? boxSize : bytes.length)
  const majorBrand = ascii(bytes, 8, 12)
  if (AVIF_BRANDS.has(majorBrand)) return false
  if (HEIC_BRANDS.has(majorBrand)) return true
  let sawHeic = false
  let sawAvif = false
  for (let offset = 16; offset + 4 <= limit; offset += 4) {
    const brand = ascii(bytes, offset, offset + 4)
    if (HEIC_BRANDS.has(brand)) sawHeic = true
    if (AVIF_BRANDS.has(brand)) sawAvif = true
  }
  if (HEIF_BRANDS.has(majorBrand)) return !sawAvif || sawHeic
  return sawHeic
}

function sniffPhotoHeader(bytes: Uint8Array): AdPhotoKind | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  if (bytes.length >= 12 && hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) {
    return 'webp'
  }
  if (bytes.length >= 12 && hasAscii(bytes, 4, 'ftyp')) {
    return isHeicContainer(bytes) ? 'heic' : 'unsupported'
  }
  if (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a') || hasAscii(bytes, 0, '%PDF')) {
    return 'unsupported'
  }
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return 'unsupported'
  }
  const textStart = ascii(bytes, 0, Math.min(bytes.length, 48)).trim().toLowerCase()
  if (
    textStart.startsWith('<svg') ||
    textStart.startsWith('<?xml') ||
    textStart.startsWith('<html')
  ) {
    return 'unsupported'
  }
  return null
}

function fileExtension(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim())
  return match?.[1]?.toLowerCase() ?? ''
}

/** Classifies an input photo from its header bytes, MIME type and filename. */
export function detectAdPhotoKind(header: Uint8Array, mime: string, name: string): AdPhotoKind {
  const sniffed = sniffPhotoHeader(header)
  if (sniffed) return sniffed
  const normalizedMime = (mime.split(';')[0] ?? '').trim().toLowerCase()
  if (normalizedMime && !ALLOWED_MIME_TYPES.has(normalizedMime)) return 'unsupported'
  if (HEIC_MIME_TYPES.has(normalizedMime)) return 'heic'
  if (JPEG_MIME_TYPES.has(normalizedMime)) return 'jpeg'
  if (normalizedMime === 'image/png') return 'png'
  if (normalizedMime === 'image/webp') return 'webp'
  const extension = fileExtension(name)
  if (HEIC_EXTENSIONS.has(extension)) return 'heic'
  if (JPEG_EXTENSIONS.has(extension)) return 'jpeg'
  if (extension === 'png') return 'png'
  if (extension === 'webp') return 'webp'
  return 'unsupported'
}

export async function readAdPhotoHeader(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, 64).arrayBuffer())
}

export function fitDimensions(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= maxSide) return { width: Math.max(1, width), height: Math.max(1, height) }
  const scale = maxSide / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export function adPhotoBaseName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]+$/, '')
  const cleaned = withoutExtension
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return cleaned || 'photo'
}

export interface EncodeJpegToFitOptions {
  width: number
  height: number
  maxSide: number
  maxBytes: number
  initialQuality: number
  encode: (width: number, height: number, quality: number) => Promise<Blob>
}

export interface EncodedJpeg {
  blob: Blob
  width: number
  height: number
  quality: number
}

const JPEG_SCALE_STEPS = [1, 0.78, 0.6, 0.45, 0.34] as const
const JPEG_QUALITY_DROPS = [0, 0.14, 0.28] as const

/**
 * Encodes a JPEG while stepping down quality and then dimensions until the
 * result fits the byte budget. Attempts are bounded to avoid pathological loops.
 */
export async function encodeJpegToFit(options: EncodeJpegToFitOptions): Promise<EncodedJpeg> {
  const base = fitDimensions(options.width, options.height, options.maxSide)
  const seen = new Set<string>()
  for (const scale of JPEG_SCALE_STEPS) {
    const width = Math.max(1, Math.round(base.width * scale))
    const height = Math.max(1, Math.round(base.height * scale))
    for (const drop of JPEG_QUALITY_DROPS) {
      const quality = Math.round(Math.max(0.3, options.initialQuality - drop) * 100) / 100
      const key = `${width}x${height}@${quality}`
      if (seen.has(key)) continue
      seen.add(key)
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential quality/dimension ladder stops at the first result within budget
      const blob = await options.encode(width, height, quality)
      if (blob.size > 0 && blob.size <= options.maxBytes) {
        return { blob, width, height, quality }
      }
    }
  }
  throw new AdPhotoError('output_too_large')
}

function isPlainJfifApp0(bytes: Uint8Array, payloadStart: number, segmentEnd: number): boolean {
  if (segmentEnd - payloadStart !== 14) return false
  if (
    bytes[payloadStart] !== 0x4a ||
    bytes[payloadStart + 1] !== 0x46 ||
    bytes[payloadStart + 2] !== 0x49 ||
    bytes[payloadStart + 3] !== 0x46 ||
    bytes[payloadStart + 4] !== 0x00
  ) {
    return false
  }
  return bytes[payloadStart + 12] === 0 && bytes[payloadStart + 13] === 0
}

/**
 * Copies a JPEG while removing every APP1..APP15 segment (Exif, XMP, IPTC,
 * ICC profiles), comment segments and non-plain-JFIF APP0 segments, including
 * segments between scans, and drops any bytes after EOI. Some browsers add an
 * ICC APP2 segment when encoding canvas JPEGs, which metadata-free upload and
 * ad-draft validation reject.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new AdPhotoError('encode_failed')
  }
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  const append = (start: number, end: number) => {
    if (end <= start) return
    const chunk = bytes.subarray(start, end)
    chunks.push(chunk)
    totalBytes += chunk.byteLength
  }
  append(0, 2)
  let offset = 2
  let seenJfif = false
  let sawFrame = false
  let sawScan = false
  let finished = false

  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) throw new AdPhotoError('encode_failed')
    const markerStart = offset
    while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1
    const marker = bytes[offset]
    if (marker === undefined || marker === 0x00 || marker === 0xd8) {
      throw new AdPhotoError('encode_failed')
    }
    offset += 1
    if (marker === 0xd9) {
      append(markerStart, offset)
      finished = true
      break
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      append(markerStart, offset)
      continue
    }
    const length = readU16(bytes, offset)
    if (length === null || length < 2) throw new AdPhotoError('encode_failed')
    const payloadStart = offset + 2
    const segmentEnd = offset + length
    if (segmentEnd > bytes.byteLength) throw new AdPhotoError('encode_failed')
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      sawFrame = true
    }

    let keep = true
    if (marker === 0xe0) {
      if (!sawScan && !seenJfif && isPlainJfifApp0(bytes, payloadStart, segmentEnd)) {
        seenJfif = true
      } else {
        keep = false
      }
    } else if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
      keep = false
    }
    if (keep) append(markerStart, segmentEnd)
    offset = segmentEnd

    if (marker === 0xda) {
      sawScan = true
      const scanStart = offset
      let foundMarker = false
      while (offset < bytes.byteLength) {
        if (bytes[offset] !== 0xff) {
          offset += 1
          continue
        }
        const ffStart = offset
        let probe = offset + 1
        while (probe < bytes.byteLength && bytes[probe] === 0xff) probe += 1
        const nextMarker = bytes[probe]
        if (nextMarker === undefined) throw new AdPhotoError('encode_failed')
        if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
          offset = probe + 1
          continue
        }
        append(scanStart, ffStart)
        offset = ffStart
        foundMarker = true
        break
      }
      if (!foundMarker) throw new AdPhotoError('encode_failed')
    }
  }

  if (!finished || !sawFrame || !sawScan) throw new AdPhotoError('encode_failed')
  const output = new Uint8Array(totalBytes)
  let position = 0
  for (const chunk of chunks) {
    output.set(chunk, position)
    position += chunk.byteLength
  }
  return output
}

function readU16(bytes: Uint8Array, offset: number): number | null {
  const hi = bytes[offset]
  const lo = bytes[offset + 1]
  if (hi === undefined || lo === undefined) return null
  return (hi << 8) | lo
}
