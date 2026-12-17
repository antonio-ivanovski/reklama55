import { AdPhotoError, AD_PHOTO_MAX_SOURCE_PIXELS, AD_PHOTO_MAX_SOURCE_SIDE } from './ad-photo-core'

export interface DecodedHeicPixels {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

type HeicWorkerReply =
  | { id: number; ok: true; width: number; height: number; pixels: ArrayBuffer }
  | { id: number; ok: false; code: 'heic_decode_failed' | 'dimensions_too_large' }

interface PendingDecode {
  resolve: (value: DecodedHeicPixels) => void
  reject: (reason: unknown) => void
}

let heicWorker: Worker | null = null
let nextRequestId = 1
const pendingDecodes = new Map<number, PendingDecode>()

function failPendingDecodes(): void {
  for (const pending of pendingDecodes.values()) {
    pending.reject(new AdPhotoError('heic_decode_failed'))
  }
  pendingDecodes.clear()
}

function discardHeicWorker(): void {
  const current = heicWorker
  heicWorker = null
  if (current) {
    try {
      current.terminate()
    } catch {
      // Worker already stopped.
    }
  }
  failPendingDecodes()
}

function ensureHeicWorker(): Worker {
  if (heicWorker) return heicWorker
  const worker = new Worker(new URL('./heic.worker.ts', import.meta.url), {
    type: 'module',
    name: 'reklama55-heic-decoder',
  })
  worker.addEventListener('message', (event: MessageEvent<HeicWorkerReply>) => {
    const reply = event.data
    if (!reply || typeof reply.id !== 'number') return
    const pending = pendingDecodes.get(reply.id)
    if (!pending) return
    pendingDecodes.delete(reply.id)
    if (reply.ok) {
      try {
        pending.resolve({
          width: reply.width,
          height: reply.height,
          data: new Uint8ClampedArray(reply.pixels),
        })
      } catch (error) {
        pending.reject(new AdPhotoError('heic_decode_failed', { cause: error }))
      }
      return
    }
    pending.reject(
      new AdPhotoError(
        reply.code === 'dimensions_too_large' ? 'dimensions_too_large' : 'heic_decode_failed',
      ),
    )
  })
  worker.addEventListener('error', () => {
    discardHeicWorker()
  })
  worker.addEventListener('messageerror', () => {
    discardHeicWorker()
  })
  heicWorker = worker
  return worker
}

/**
 * Lazily starts the bundled same-origin HEIC worker and decodes one image.
 * The caller's buffer is transferred to avoid copying large photos.
 */
export function decodeHeicInWorker(buffer: ArrayBuffer): Promise<DecodedHeicPixels> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = ensureHeicWorker()
    } catch (error) {
      reject(new AdPhotoError('heic_decode_failed', { cause: error }))
      return
    }
    const id = nextRequestId
    nextRequestId += 1
    pendingDecodes.set(id, { resolve, reject })
    try {
      worker.postMessage(
        {
          id,
          buffer,
          maxSide: AD_PHOTO_MAX_SOURCE_SIDE,
          maxPixels: AD_PHOTO_MAX_SOURCE_PIXELS,
        },
        [buffer],
      )
    } catch (error) {
      pendingDecodes.delete(id)
      reject(new AdPhotoError('heic_decode_failed', { cause: error }))
    }
  })
}
