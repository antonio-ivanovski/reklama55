import { describe, expect, spyOn, test } from 'bun:test'

import {
  AdPhotoError,
  AD_PHOTO_MAX_INPUT_BYTES,
  AD_PHOTO_MAX_SOURCE_SIDE,
  AD_PHOTO_MAX_THUMBNAIL_BYTES,
  AD_PHOTO_MAX_UPLOAD_BYTES,
  adPhotoBaseName,
  adPhotoErrorMessage,
  detectAdPhotoKind,
  encodeJpegToFit,
  fitDimensions,
  stripJpegMetadata,
  type AdPhotoErrorCode,
} from '#/features/account/ad-photo-core'
import { prepareAdPhoto } from '#/features/account/ad-photo-process'
import { decodeHeicWithLibheif } from '#/features/account/heic-libheif'
import { isMetadataFreeJpeg } from '#/lib/ad-drafting'

import { REAL_HEIC_BASE64 } from './ad-photos-fixture'

const encoder = new TextEncoder()

function bytesOf(text: string): Uint8Array {
  return encoder.encode(text)
}

function makeFile(bytes: Uint8Array, name: string, type: string): File {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new File([copy.buffer], name, { type })
}

function jpegHeader(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
}

function jpegWithMetadata(
  options: { exif?: boolean; icc?: boolean; comment?: boolean } = {},
): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [0xff, 0xd8]
  bytes.push(0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0)
  if (options.exif) {
    const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]
    bytes.push(0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff, ...payload)
  }
  if (options.icc) {
    const payload = Array.from('ICC_PROFILE\0', (ch) => ch.charCodeAt(0))
    bytes.push(0xff, 0xe2, 0, payload.length + 2, ...payload)
  }
  if (options.comment) {
    bytes.push(0xff, 0xfe, 0, 8, 0x74, 0x65, 0x73, 0x74, 0x21, 0x00)
  }
  bytes.push(0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00)
  bytes.push(0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00)
  bytes.push(0x12, 0x34, 0xff, 0xd9)
  return new Uint8Array(bytes)
}

async function expectPhotoError(
  promise: Promise<unknown>,
  code: AdPhotoErrorCode,
): Promise<AdPhotoError> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(AdPhotoError)
    if (!(error instanceof AdPhotoError)) throw error
    expect(error.code).toBe(code)
    return error
  }
  throw new Error(`Expected AdPhotoError ${code}`)
}

function pngHeader(): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
}

function webpHeader(): Uint8Array {
  const bytes = new Uint8Array(16)
  bytes.set(bytesOf('RIFF'), 0)
  bytes.set(bytesOf('WEBP'), 8)
  return bytes
}

function ftypHeader(major: string, compatible: string[]): Uint8Array {
  const bytes = new Uint8Array(16 + compatible.length * 4)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, bytes.length)
  bytes.set(bytesOf('ftyp'), 4)
  bytes.set(bytesOf(major), 8)
  compatible.forEach((brand, index) => {
    bytes.set(bytesOf(brand), 16 + index * 4)
  })
  return bytes
}

interface CanvasRecord {
  width: number
  height: number
  quality: number
}

function createFakeCanvas(
  records: CanvasRecord[],
  options: { context?: 'ok' | 'null'; blob?: 'jpeg' | 'null' } = {},
): (width: number, height: number) => HTMLCanvasElement {
  return (width, height) => {
    const context =
      options.context === 'null'
        ? null
        : {
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            fillStyle: '',
            fillRect() {},
            drawImage() {},
          }
    const canvas = {
      width,
      height,
      getContext: () => context,
      toBlob: (callback: (blob: Blob | null) => void, _type = 'image/jpeg', quality = 0.9) => {
        records.push({ width, height, quality })
        if (options.blob === 'null') {
          callback(null)
          return
        }
        const encoded = jpegWithMetadata({ icc: true, exif: true, comment: true })
        callback(new Blob([encoded], { type: 'image/jpeg' }))
      },
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- minimal canvas test double
    return canvas as unknown as HTMLCanvasElement
  }
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

describe('ad photo detection and errors', () => {
  test('classifies supported formats from header, MIME and extension', () => {
    expect(detectAdPhotoKind(jpegHeader(), 'application/octet-stream', 'photo.bin')).toBe('jpeg')
    expect(detectAdPhotoKind(pngHeader(), '', 'photo')).toBe('png')
    expect(detectAdPhotoKind(webpHeader(), 'image/webp', 'photo.webp')).toBe('webp')
    expect(detectAdPhotoKind(ftypHeader('heic', ['mif1']), '', 'IMG_1.HEIC')).toBe('heic')
    expect(detectAdPhotoKind(ftypHeader('mif1', ['mif1', 'heic']), '', 'photo')).toBe('heic')
    expect(detectAdPhotoKind(ftypHeader('mif1', ['avif']), '', 'photo.avif')).toBe('unsupported')
    expect(detectAdPhotoKind(ftypHeader('avif', ['mif1', 'avif']), '', 'photo')).toBe('unsupported')
    expect(detectAdPhotoKind(bytesOf('GIF89a......'), 'image/gif', 'anim.gif')).toBe('unsupported')
    expect(detectAdPhotoKind(new Uint8Array([]), 'image/heic', 'photo.heic')).toBe('heic')
    expect(detectAdPhotoKind(new Uint8Array([]), 'image/heif', 'photo')).toBe('heic')
    expect(detectAdPhotoKind(new Uint8Array([]), 'image/jpeg', 'photo')).toBe('jpeg')
    expect(detectAdPhotoKind(new Uint8Array([]), '', 'photo.webp')).toBe('webp')
    expect(detectAdPhotoKind(new Uint8Array([]), 'image/svg+xml', 'photo.svg')).toBe('unsupported')
  })

  test('provides distinct bilingual error copy for every photo error code', () => {
    const codes: AdPhotoErrorCode[] = [
      'empty_file',
      'input_too_large',
      'unsupported_type',
      'decode_failed',
      'heic_decode_failed',
      'dimensions_too_large',
      'encode_failed',
      'output_too_large',
    ]
    for (const code of codes) {
      const mk = adPhotoErrorMessage(code, 'mk')
      const en = adPhotoErrorMessage(code, 'en')
      expect(mk.length).toBeGreaterThan(15)
      expect(en.length).toBeGreaterThan(15)
      expect(mk).not.toBe(en)
    }
    expect(adPhotoErrorMessage('heic_decode_failed', 'en')).not.toContain('HEIC')
    expect(adPhotoErrorMessage('unsupported_type', 'mk')).not.toContain('HEIC')
  })

  test('sanitizes base names and fits dimensions within a side limit', () => {
    expect(adPhotoBaseName('IMG_1234.HEIC')).toBe('IMG_1234')
    expect(adPhotoBaseName('  my photo (1).jpeg  ')).toBe('my-photo-1')
    expect(adPhotoBaseName('.jpg')).toBe('photo')
    expect(adPhotoBaseName('слика 2026.heic')).toBe('слика-2026')
    expect(fitDimensions(4000, 3000, 2560)).toEqual({ width: 2560, height: 1920 })
    expect(fitDimensions(3000, 4000, 2560)).toEqual({ width: 1920, height: 2560 })
    expect(fitDimensions(640, 480, 640)).toEqual({ width: 640, height: 480 })
    expect(fitDimensions(1001, 1, 1000)).toEqual({ width: 1000, height: 1 })
  })
})

describe('JPEG encoding budget', () => {
  test('steps down quality and dimensions until it fits, with bounded attempts', async () => {
    const attempts: CanvasRecord[] = []
    const result = await encodeJpegToFit({
      width: 400,
      height: 300,
      maxSide: 400,
      maxBytes: 20_000,
      initialQuality: 0.9,
      encode: async (width, height, quality) => {
        attempts.push({ width, height, quality })
        return new Blob([new Uint8Array(Math.round(width * height * quality))], {
          type: 'image/jpeg',
        })
      },
    })
    expect(result.blob.size).toBeLessThanOrEqual(20_000)
    expect(attempts.length).toBeGreaterThan(1)
    expect(attempts.length).toBeLessThanOrEqual(15)
    expect(result.width).toBe(180)
    expect(result.height).toBe(135)
    expect(result.quality).toBeCloseTo(0.76, 5)

    const quickAttempts: CanvasRecord[] = []
    const quick = await encodeJpegToFit({
      width: 1000,
      height: 500,
      maxSide: 500,
      maxBytes: 100_000,
      initialQuality: 0.9,
      encode: async (width, height, quality) => {
        quickAttempts.push({ width, height, quality })
        return new Blob([new Uint8Array(Math.round(width * height * quality * 0.01))], {
          type: 'image/jpeg',
        })
      },
    })
    expect(quickAttempts).toEqual([{ width: 500, height: 250, quality: 0.9 }])
    expect(quick.blob.size).toBeLessThanOrEqual(100_000)

    await expectPhotoError(
      encodeJpegToFit({
        width: 100,
        height: 100,
        maxSide: 100,
        maxBytes: 1,
        initialQuality: 0.9,
        encode: async () => new Blob([new Uint8Array(10)]),
      }),
      'output_too_large',
    )
  })

  test('strips encoder-added APP1/APP2/COM metadata and keeps a plain JFIF header', () => {
    const clean = jpegWithMetadata()
    expect(isMetadataFreeJpeg(clean)).toBe(true)
    const withMetadata = jpegWithMetadata({ exif: true, icc: true, comment: true })
    expect(isMetadataFreeJpeg(withMetadata)).toBe(false)
    const stripped = stripJpegMetadata(withMetadata)
    expect(isMetadataFreeJpeg(stripped)).toBe(true)
    expect(Array.from(stripped)).toEqual(Array.from(clean))
    expect(stripped.at(-2)).toBe(0xff)
    expect(stripped.at(-1)).toBe(0xd9)

    const trailing = new Uint8Array(withMetadata.byteLength + 3)
    trailing.set(withMetadata)
    trailing.set([0x00, 0xaa, 0xbb], withMetadata.byteLength)
    expect(Array.from(stripJpegMetadata(trailing))).toEqual(Array.from(clean))

    const midScan = new Uint8Array(clean.byteLength + 8)
    midScan.set(clean.subarray(0, clean.byteLength - 2))
    midScan.set([0xff, 0xe2, 0x00, 0x04, 0x41, 0x42, 0xff, 0xd9], clean.byteLength - 2)
    expect(Array.from(stripJpegMetadata(midScan))).toEqual(Array.from(clean))
    expect(() => stripJpegMetadata(new Uint8Array([1, 2, 3, 4]))).toThrow(AdPhotoError)
  })
})

describe('ad photo preparation', () => {
  test('validates bounds and maps failures to bilingual error codes', async () => {
    await expectPhotoError(
      prepareAdPhoto(makeFile(new Uint8Array(0), 'empty.jpg', 'image/jpeg')),
      'empty_file',
    )

    const oversized = makeFile(jpegHeader(), 'huge.heic', 'image/heic')
    Object.defineProperty(oversized, 'size', { value: AD_PHOTO_MAX_INPUT_BYTES + 1 })
    await expectPhotoError(prepareAdPhoto(oversized), 'input_too_large')

    const gif = makeFile(bytesOf('GIF89a......'), 'anim.gif', 'image/gif')
    await expectPhotoError(prepareAdPhoto(gif), 'unsupported_type')

    const jpeg = makeFile(jpegHeader(), 'photo.jpg', 'image/jpeg')
    await expectPhotoError(
      prepareAdPhoto(jpeg, {
        decodeFile: async () => {
          throw new Error('boom')
        },
      }),
      'decode_failed',
    )

    const heic = makeFile(ftypHeader('heic', ['mif1']), 'photo.heic', 'image/heic')
    await expectPhotoError(
      prepareAdPhoto(heic, {
        decodeFile: async () => {
          throw new Error('boom')
        },
      }),
      'heic_decode_failed',
    )

    let closed = false
    await expectPhotoError(
      prepareAdPhoto(jpeg, {
        decodeFile: async () => ({
          width: AD_PHOTO_MAX_SOURCE_SIDE + 1,
          height: 10,
          draw() {},
          close() {
            closed = true
          },
        }),
      }),
      'dimensions_too_large',
    )
    expect(closed).toBe(true)

    closed = false
    await expectPhotoError(
      prepareAdPhoto(jpeg, {
        decodeFile: async () => ({
          width: 100,
          height: 100,
          draw() {},
          close() {
            closed = true
          },
        }),
        createCanvas: createFakeCanvas([], { context: 'null' }),
      }),
      'encode_failed',
    )
    expect(closed).toBe(true)

    closed = false
    await expectPhotoError(
      prepareAdPhoto(jpeg, {
        decodeFile: async () => ({
          width: 100,
          height: 100,
          draw() {},
          close() {
            closed = true
          },
        }),
        createCanvas: createFakeCanvas([], { blob: 'null' }),
      }),
      'encode_failed',
    )
    expect(closed).toBe(true)
  })

  test('produces a JPEG upload and a separate metadata-safe thumbnail', async () => {
    const jpeg = makeFile(jpegHeader(), 'photo name.jpg', 'image/jpeg')
    const records: CanvasRecord[] = []
    const draws: Array<[number, number]> = []
    const progress: number[] = []
    let closed = false
    const prepared = await prepareAdPhoto(jpeg, {
      onProgress: (value) => progress.push(value),
      decodeFile: async (_file, kind) => {
        expect(kind).toBe('jpeg')
        return {
          width: 800,
          height: 600,
          draw: (_ctx, width, height) => draws.push([width, height]),
          close: () => {
            closed = true
          },
        }
      },
      createCanvas: createFakeCanvas(records),
    })
    expect(closed).toBe(true)
    expect(prepared.convertedFromHeic).toBe(false)
    expect(prepared.width).toBe(800)
    expect(prepared.height).toBe(600)
    expect(prepared.uploadFile.name).toBe('photo-name.jpg')
    expect(prepared.uploadFile.type).toBe('image/jpeg')
    expect(prepared.uploadFile.size).toBeGreaterThan(0)
    expect(prepared.uploadFile.size).toBeLessThanOrEqual(AD_PHOTO_MAX_UPLOAD_BYTES)
    expect(prepared.thumbnailFile.name).toBe('photo-name-thumb.jpg')
    expect(prepared.thumbnailFile.type).toBe('image/jpeg')
    expect(prepared.thumbnailFile.size).toBeGreaterThan(0)
    expect(prepared.thumbnailFile.size).toBeLessThanOrEqual(AD_PHOTO_MAX_THUMBNAIL_BYTES)
    expect(draws).toEqual([
      [800, 600],
      [640, 480],
    ])
    expect(records.map((item) => item.width)).toEqual([800, 640])
    expect(progress[0]).toBe(5)
    expect(progress.at(-1)).toBe(92)
  })

  test('strips encoder-added metadata from the upload JPEG and the AI thumbnail', async () => {
    const jpeg = makeFile(jpegHeader(), 'photo.jpg', 'image/jpeg')
    const records: CanvasRecord[] = []
    const prepared = await prepareAdPhoto(jpeg, {
      decodeFile: async () => ({ width: 320, height: 240, draw() {}, close() {} }),
      createCanvas: createFakeCanvas(records),
    })
    const clean = jpegWithMetadata()
    const uploadBytes = new Uint8Array(await prepared.uploadFile.arrayBuffer())
    const thumbnailBytes = new Uint8Array(await prepared.thumbnailFile.arrayBuffer())
    expect(isMetadataFreeJpeg(uploadBytes)).toBe(true)
    expect(isMetadataFreeJpeg(thumbnailBytes)).toBe(true)
    expect(Array.from(uploadBytes)).toEqual(Array.from(clean))
    expect(Array.from(thumbnailBytes)).toEqual(Array.from(clean))
    expect(uploadBytes.byteLength).toBeLessThan(
      jpegWithMetadata({ icc: true, exif: true, comment: true }).byteLength,
    )
    expect(thumbnailBytes.byteLength).toBeLessThanOrEqual(AD_PHOTO_MAX_THUMBNAIL_BYTES)
    expect(records).toHaveLength(2)
  })

  test('decodes a real HEIC fixture into JPEG upload and AI thumbnail files', async () => {
    const heicBytes = new Uint8Array(Buffer.from(REAL_HEIC_BASE64, 'base64'))
    const file = makeFile(heicBytes, 'IMG_0001.HEIC', 'image/heic')
    const records: CanvasRecord[] = []
    const draws: Array<[number, number]> = []
    let closed = false
    const prepared = await prepareAdPhoto(file, {
      decodeFile: async (input, kind) => {
        expect(kind).toBe('heic')
        const decoded = await decodeHeicWithLibheif(await input.arrayBuffer())
        return {
          width: decoded.width,
          height: decoded.height,
          draw: (_ctx, width, height) => draws.push([width, height]),
          close: () => {
            closed = true
          },
        }
      },
      createCanvas: createFakeCanvas(records),
    })
    expect(closed).toBe(true)
    expect(prepared.convertedFromHeic).toBe(true)
    expect(prepared.width).toBe(320)
    expect(prepared.height).toBe(240)
    expect(prepared.uploadFile.name).toBe('IMG_0001.jpg')
    expect(prepared.uploadFile.type).toBe('image/jpeg')
    expect(prepared.uploadFile.size).toBeLessThanOrEqual(AD_PHOTO_MAX_UPLOAD_BYTES)
    expect(prepared.thumbnailFile.name).toBe('IMG_0001-thumb.jpg')
    expect(prepared.thumbnailFile.type).toBe('image/jpeg')
    expect(prepared.thumbnailFile.size).toBeLessThanOrEqual(AD_PHOTO_MAX_THUMBNAIL_BYTES)
    expect(draws).toEqual([
      [320, 240],
      [320, 240],
    ])
    expect(records).toHaveLength(2)
  })
})

describe('bundled HEIC decoder', () => {
  test('decodes the real HEIC fixture and enforces size limits', async () => {
    const bytes = new Uint8Array(Buffer.from(REAL_HEIC_BASE64, 'base64'))
    const buffer = arrayBufferOf(bytes)
    const decoded = await decodeHeicWithLibheif(buffer)
    expect(decoded.width).toBe(320)
    expect(decoded.height).toBe(240)
    expect(decoded.data.length).toBe(320 * 240 * 4)
    let alphaIsOpaque = true
    for (let index = 3; index < decoded.data.length; index += 4) {
      if (decoded.data[index] !== 255) {
        alphaIsOpaque = false
        break
      }
    }
    expect(alphaIsOpaque).toBe(true)
    let hasColour = false
    for (let index = 0; index < Math.min(4000, decoded.data.length); index += 1) {
      if ((decoded.data[index] ?? 0) > 0) {
        hasColour = true
        break
      }
    }
    expect(hasColour).toBe(true)

    const boundsError = await expectPhotoError(
      decodeHeicWithLibheif(arrayBufferOf(bytes), { maxSide: 100 }),
      'dimensions_too_large',
    )
    expect(boundsError).toBeInstanceOf(AdPhotoError)

    const logSpy = spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      await expectPhotoError(
        decodeHeicWithLibheif(new Uint8Array([1, 2, 3, 4]).buffer),
        'heic_decode_failed',
      )
    } finally {
      logSpy.mockRestore()
    }
  }, 20_000)
})
