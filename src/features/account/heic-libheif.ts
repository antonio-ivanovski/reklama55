import createLibheif, {
  type LibheifDecoder,
  type LibheifImage,
  type LibheifModule,
} from 'libheif-js/libheif-wasm/libheif-bundle.mjs'

import { AdPhotoError, AD_PHOTO_MAX_SOURCE_PIXELS, AD_PHOTO_MAX_SOURCE_SIDE } from './ad-photo-core'

export interface DecodedHeicPixels {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

export interface DecodeHeicLimits {
  maxSide?: number
  maxPixels?: number
}

let libheifPromise: Promise<LibheifModule> | null = null

function loadLibheif(): Promise<LibheifModule> {
  if (!libheifPromise) {
    libheifPromise = Promise.resolve(createLibheif()).catch((error: unknown) => {
      libheifPromise = null
      throw error
    })
  }
  return libheifPromise
}

/**
 * Decodes the primary image of a HEIC/HEIF buffer to RGBA pixels using the
 * bundled libheif WASM build. Runs inside the dedicated HEIC worker (and in
 * tests); never import this module from main-thread UI code.
 */
export async function decodeHeicWithLibheif(
  buffer: ArrayBuffer,
  limits: DecodeHeicLimits = {},
): Promise<DecodedHeicPixels> {
  const maxSide = limits.maxSide ?? AD_PHOTO_MAX_SOURCE_SIDE
  const maxPixels = limits.maxPixels ?? AD_PHOTO_MAX_SOURCE_PIXELS

  let libheif: LibheifModule
  try {
    libheif = await loadLibheif()
  } catch (error) {
    throw new AdPhotoError('heic_decode_failed', { cause: error })
  }

  let decoder: LibheifDecoder | null = null
  let images: LibheifImage[] = []
  try {
    decoder = new libheif.HeifDecoder()
    try {
      images = decoder.decode(new Uint8Array(buffer))
    } catch (error) {
      throw new AdPhotoError('heic_decode_failed', { cause: error })
    }
    if (images.length === 0) throw new AdPhotoError('heic_decode_failed')
    const image = images.find((item) => item.is_primary()) ?? images[0]
    if (!image) throw new AdPhotoError('heic_decode_failed')

    const width = image.get_width()
    const height = image.get_height()
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new AdPhotoError('heic_decode_failed')
    }
    if (width > maxSide || height > maxSide || width * height > maxPixels) {
      throw new AdPhotoError('dimensions_too_large')
    }

    const expectedBytes = width * height * 4
    const pixels = new Uint8ClampedArray(expectedBytes)
    for (let index = 3; index < expectedBytes; index += 4) pixels[index] = 255
    const target = { width, height, data: pixels }

    const result = await new Promise<DecodedHeicPixels | null>((resolve) => {
      try {
        image.display(target, (decoded) => {
          if (!decoded || !decoded.data || decoded.data.length < expectedBytes) {
            resolve(null)
            return
          }
          resolve({ width, height, data: decoded.data })
        })
      } catch {
        resolve(null)
      }
    })
    if (!result) throw new AdPhotoError('heic_decode_failed')
    return result
  } finally {
    for (const item of images) {
      try {
        item.free()
      } catch {
        // The image handle may already be released after a decode failure.
      }
    }
    if (decoder?.decoder) {
      try {
        libheif.heif_context_free(decoder.decoder)
      } catch {
        // Context cleanup must never mask the decode result.
      }
    }
  }
}
