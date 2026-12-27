import type { AdImageSet } from '#/lib/domain'
import {
  bytesToBase64,
  fetchListingPhoto,
  sanitizeListingPhotoUrl,
} from '#/server/listing-photo.server'

export const IMAGE_LIMITS = { preview: 6, detail: 3, urls: 12 } as const
export const IMAGE_METADATA_CHARS = 3000
const MAX_BASE64_CHARS = 4 * 1024 * 1024
const CONCURRENCY = 3

export interface ImageBlock {
  type: 'image'
  mimeType: 'image/jpeg' | 'image/png'
  data: string
}

export function galleryUrl(raw: string | undefined): string | null {
  const safe = sanitizeListingPhotoUrl(raw)
  if (!safe || safe.length > 2048) return null
  const url = new URL(safe)
  if (!/^\/photos\/big\/[^/]+(?:\/[^/]+)*$/.test(url.pathname) || /%2f|%5c/i.test(url.pathname))
    return null
  url.search = ''
  url.hash = ''
  return url.href
}

/** The nth image block corresponds to the nth successful entry, even after partial failures. */
export async function readGallery(
  id: number,
  gallery: AdImageSet[],
  mode: keyof typeof IMAGE_LIMITS,
  indices: number[],
  paged: boolean,
) {
  const images: { index: number; url: string }[] = []
  const failed: number[] = []
  const blocks: ImageBlock[] = []
  const metadata = {
    id,
    mode,
    total_images: gallery.length,
    images,
    failed_indices: failed,
    next_start: null as number | null,
  }
  let remaining = MAX_BASE64_CHARS
  for (let offset = 0; offset < indices.length; offset += CONCURRENCY) {
    const batch = await Promise.all(
      indices.slice(offset, offset + CONCURRENCY).map(async (index) => {
        const url = galleryUrl(gallery[index - 1]?.big)
        const photo =
          url && mode !== 'urls'
            ? await fetchListingPhoto(url, {
                size: mode === 'preview' ? 'medium' : 'big',
              })
            : null
        return { index, url, photo }
      }),
    )
    for (const { index, url, photo } of batch) {
      if (paged) metadata.next_start = index < gallery.length ? index + 1 : null
      if (!url || (!photo && mode !== 'urls')) {
        failed.push(index)
        continue
      }
      const encodedLength = photo ? 4 * Math.ceil(photo.bytes.length / 3) : 0
      images.push({ index, url })
      // Reserve room for remaining failed indices and the continuation number.
      if (
        encodedLength > remaining ||
        JSON.stringify(metadata).length > IMAGE_METADATA_CHARS - 160
      ) {
        images.pop()
        if (paged) {
          metadata.next_start = index
          return { metadata, blocks }
        }
        failed.push(index)
        continue
      }
      if (photo) {
        remaining -= encodedLength
        blocks.push({ type: 'image', mimeType: photo.mime, data: bytesToBase64(photo.bytes) })
      }
    }
  }
  return { metadata, blocks }
}
