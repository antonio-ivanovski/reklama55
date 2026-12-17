import { AdPhotoError, AD_PHOTO_MAX_SOURCE_PIXELS, AD_PHOTO_MAX_SOURCE_SIDE } from './ad-photo-core'
import { decodeHeicWithLibheif } from './heic-libheif'

interface HeicWorkerRequest {
  id: number
  buffer: ArrayBuffer
  maxSide?: number
  maxPixels?: number
}

type HeicWorkerResponse =
  | { id: number; ok: true; width: number; height: number; pixels: ArrayBuffer }
  | { id: number; ok: false; code: 'heic_decode_failed' | 'dimensions_too_large' }

function isHeicWorkerRequest(value: unknown): value is HeicWorkerRequest {
  if (typeof value !== 'object' || value === null) return false
  if (!('id' in value) || typeof value.id !== 'number') return false
  if (!('buffer' in value) || !(value.buffer instanceof ArrayBuffer)) return false
  if ('maxSide' in value && typeof value.maxSide !== 'number') return false
  if ('maxPixels' in value && typeof value.maxPixels !== 'number') return false
  return true
}

let queue: Promise<void> = Promise.resolve()

// Dedicated worker scope shares addEventListener/postMessage with Window in the
// DOM lib, but uses the worker's StructuredSerializeOptions transfer form.
globalThis.addEventListener('message', (event: MessageEvent<unknown>) => {
  const data = event.data
  if (!isHeicWorkerRequest(data)) return
  queue = queue
    .then(async () => {
      try {
        const decoded = await decodeHeicWithLibheif(data.buffer, {
          maxSide: data.maxSide ?? AD_PHOTO_MAX_SOURCE_SIDE,
          maxPixels: data.maxPixels ?? AD_PHOTO_MAX_SOURCE_PIXELS,
        })
        const pixels = decoded.data
        let pixelsBuffer: ArrayBuffer
        if (pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength) {
          pixelsBuffer = pixels.buffer
        } else {
          const copy = new Uint8ClampedArray(pixels)
          pixelsBuffer = copy.buffer
        }
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- dedicated worker postMessage takes StructuredSerializeOptions, not targetOrigin
        globalThis.postMessage(
          {
            id: data.id,
            ok: true,
            width: decoded.width,
            height: decoded.height,
            pixels: pixelsBuffer,
          },
          { transfer: [pixelsBuffer] },
        )
      } catch (error) {
        const code =
          error instanceof AdPhotoError && error.code === 'dimensions_too_large'
            ? 'dimensions_too_large'
            : 'heic_decode_failed'
        workerPostFailure(data.id, code)
      }
      return undefined
    })
    .catch(() => undefined)
})

function workerPostFailure(
  id: number,
  code: Extract<HeicWorkerResponse, { ok: false }>['code'],
): void {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- dedicated worker postMessage takes StructuredSerializeOptions, not targetOrigin
  globalThis.postMessage({ id, ok: false, code })
}
