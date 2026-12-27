import type { AdDetail } from '#/lib/domain'
import {
  fetchListingPhoto,
  bytesToBase64,
  sanitizeListingPhotoUrl,
  type FetchPhotoOptions,
  type ListingPhoto,
} from '#/server/listing-photo.server'

export {
  normalizePhotoMime,
  sanitizeListingPhotoUrl as sanitizeOgPhotoUrl,
  sniffImageMime,
} from '#/server/listing-photo.server'

export interface OgPhotoAsset extends ListingPhoto {
  dataUri: string
}

export function pickAdPhotoUrl(ad: Pick<AdDetail, 'images' | 'imageUrl'>): string | null {
  for (const image of ad.images.slice(0, 5)) {
    const safe = sanitizeListingPhotoUrl(image.big)
    if (safe) return safe
  }
  return sanitizeListingPhotoUrl(ad.imageUrl)
}

export async function fetchOgPhoto(
  url: string,
  options: FetchPhotoOptions = {},
): Promise<OgPhotoAsset | null> {
  const photo = await fetchListingPhoto(url, options)
  return photo
    ? { ...photo, dataUri: `data:${photo.mime};base64,${bytesToBase64(photo.bytes)}` }
    : null
}
