import {
  AdPhotoError,
  AD_PHOTO_MAX_INPUT_BYTES,
  AD_PHOTO_MAX_OUTPUT_SIDE,
  AD_PHOTO_MAX_SOURCE_PIXELS,
  AD_PHOTO_MAX_SOURCE_SIDE,
  AD_PHOTO_MAX_THUMBNAIL_BYTES,
  AD_PHOTO_MAX_UPLOAD_BYTES,
  AD_PHOTO_THUMBNAIL_SIDE,
  adPhotoBaseName,
  detectAdPhotoKind,
  encodeJpegToFit,
  readAdPhotoHeader,
  stripJpegMetadata,
  type AdPhotoInputKind,
  type EncodedJpeg,
} from './ad-photo-core'
import { decodeHeicInWorker } from './ad-photo-heic'

export interface DecodedPhoto {
  width: number
  height: number
  draw(ctx: CanvasRenderingContext2D, width: number, height: number): void
  close(): void
}

export interface PrepareAdPhotoOptions {
  onProgress?: (progress: number) => void
  /** Test seams; browser callers omit these and use the native/worker pipeline. */
  decodeFile?: (file: File, kind: AdPhotoInputKind) => Promise<DecodedPhoto>
  createCanvas?: (width: number, height: number) => HTMLCanvasElement
}

export interface PreparedAdPhoto {
  uploadFile: File
  thumbnailFile: File
  width: number
  height: number
  convertedFromHeic: boolean
}

function wrapBitmap(bitmap: ImageBitmap): DecodedPhoto {
  return {
    width: bitmap.width,
    height: bitmap.height,
    draw: (ctx, width, height) => {
      ctx.drawImage(bitmap, 0, 0, width, height)
    },
    close: () => {
      bitmap.close()
    },
  }
}

async function createNativeBitmap(file: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('createImageBitmap is unavailable')
  }
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch (error) {
    // Older engines reject the options dictionary; retry once without it.
    if (error instanceof TypeError) return await createImageBitmap(file)
    throw error
  }
}

async function decodeNativePhoto(file: Blob): Promise<DecodedPhoto> {
  return wrapBitmap(await createNativeBitmap(file))
}

async function decodeHeicPhoto(file: Blob): Promise<DecodedPhoto> {
  const buffer = await file.arrayBuffer()
  const decoded = await decodeHeicInWorker(buffer)
  if (typeof createImageBitmap !== 'function') {
    throw new AdPhotoError('heic_decode_failed')
  }
  const pixels = new Uint8ClampedArray(decoded.data.length)
  pixels.set(decoded.data)
  const imageData = new ImageData(pixels, decoded.width, decoded.height)
  return wrapBitmap(await createImageBitmap(imageData))
}

function createBrowserCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === 'undefined') throw new AdPhotoError('encode_failed')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

async function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (result) => {
          if (!result || result.size === 0) {
            reject(new AdPhotoError('encode_failed'))
            return
          }
          resolve(result)
        },
        'image/jpeg',
        quality,
      )
    } catch (error) {
      reject(new AdPhotoError('encode_failed', { cause: error }))
    }
  })
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = new Uint8Array(await blob.arrayBuffer())
  } catch (error) {
    throw new AdPhotoError('encode_failed', { cause: error })
  }
  const cleaned = stripJpegMetadata(bytes)
  return new Blob([cleaned], { type: 'image/jpeg' })
}

async function encodeDecodedJpeg(
  decoded: DecodedPhoto,
  options: {
    maxSide: number
    maxBytes: number
    initialQuality: number
    createCanvas: (width: number, height: number) => HTMLCanvasElement
  },
): Promise<EncodedJpeg> {
  return encodeJpegToFit({
    width: decoded.width,
    height: decoded.height,
    maxSide: options.maxSide,
    maxBytes: options.maxBytes,
    initialQuality: options.initialQuality,
    encode: async (width, height, quality) => {
      const canvas = options.createCanvas(width, height)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new AdPhotoError('encode_failed')
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height)
      decoded.draw(ctx, width, height)
      return await canvasToJpegBlob(canvas, quality)
    },
  })
}

/**
 * Decodes an uploaded photo, applies orientation, strips metadata by drawing
 * it to a fresh canvas and encodes a JPEG upload (<= 6 MiB, long side <= 2560)
 * plus a separate metadata-free AI thumbnail (<= 512 KiB, long side <= 640).
 * HEIC/HEIF is decoded natively when possible and otherwise through the lazy
 * bundled libheif worker.
 */
export async function prepareAdPhoto(
  file: File,
  options: PrepareAdPhotoOptions = {},
): Promise<PreparedAdPhoto> {
  const report = (progress: number) => {
    options.onProgress?.(progress)
  }
  report(5)
  if (file.size <= 0) throw new AdPhotoError('empty_file')
  if (file.size > AD_PHOTO_MAX_INPUT_BYTES) throw new AdPhotoError('input_too_large')

  let header: Uint8Array
  try {
    header = await readAdPhotoHeader(file)
  } catch (error) {
    throw new AdPhotoError('decode_failed', { cause: error })
  }
  const kind = detectAdPhotoKind(header, file.type, file.name)
  if (kind === 'unsupported') throw new AdPhotoError('unsupported_type')
  report(15)

  let decoded: DecodedPhoto
  if (options.decodeFile) {
    try {
      decoded = await options.decodeFile(file, kind)
    } catch (error) {
      if (error instanceof AdPhotoError) throw error
      throw new AdPhotoError(kind === 'heic' ? 'heic_decode_failed' : 'decode_failed', {
        cause: error,
      })
    }
  } else if (kind === 'heic') {
    try {
      decoded = await decodeNativePhoto(file)
    } catch {
      try {
        decoded = await decodeHeicPhoto(file)
      } catch (error) {
        if (error instanceof AdPhotoError) throw error
        throw new AdPhotoError('heic_decode_failed', { cause: error })
      }
    }
  } else {
    try {
      decoded = await decodeNativePhoto(file)
    } catch (error) {
      throw new AdPhotoError('decode_failed', { cause: error })
    }
  }

  try {
    if (
      !Number.isFinite(decoded.width) ||
      !Number.isFinite(decoded.height) ||
      decoded.width <= 0 ||
      decoded.height <= 0 ||
      decoded.width > AD_PHOTO_MAX_SOURCE_SIDE ||
      decoded.height > AD_PHOTO_MAX_SOURCE_SIDE ||
      decoded.width * decoded.height > AD_PHOTO_MAX_SOURCE_PIXELS
    ) {
      throw new AdPhotoError('dimensions_too_large')
    }
    report(40)

    const baseName = adPhotoBaseName(file.name)
    const createCanvas = options.createCanvas ?? createBrowserCanvas
    report(55)
    const uploadEncoded = await encodeDecodedJpeg(decoded, {
      maxSide: AD_PHOTO_MAX_OUTPUT_SIDE,
      maxBytes: AD_PHOTO_MAX_UPLOAD_BYTES,
      initialQuality: 0.9,
      createCanvas,
    })
    report(72)
    const thumbnailEncoded = await encodeDecodedJpeg(decoded, {
      maxSide: AD_PHOTO_THUMBNAIL_SIDE,
      maxBytes: AD_PHOTO_MAX_THUMBNAIL_BYTES,
      initialQuality: 0.82,
      createCanvas,
    })
    report(92)

    const lastModified = Date.now()
    const uploadFile = new File([uploadEncoded.blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified,
    })
    const thumbnailFile = new File([thumbnailEncoded.blob], `${baseName}-thumb.jpg`, {
      type: 'image/jpeg',
      lastModified,
    })
    if (uploadFile.size <= 0 || uploadFile.size > AD_PHOTO_MAX_UPLOAD_BYTES) {
      throw new AdPhotoError('output_too_large')
    }
    if (thumbnailFile.size <= 0 || thumbnailFile.size > AD_PHOTO_MAX_THUMBNAIL_BYTES) {
      throw new AdPhotoError('output_too_large')
    }
    return {
      uploadFile,
      thumbnailFile,
      width: decoded.width,
      height: decoded.height,
      convertedFromHeic: kind === 'heic',
    }
  } finally {
    try {
      decoded.close()
    } catch {
      // Release failures must not hide the preparation result.
    }
  }
}
