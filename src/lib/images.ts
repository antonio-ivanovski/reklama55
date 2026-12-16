import type { AdImageSet, AdSummary } from './domain'

const PHOTO_SIZE_SEGMENT = /\/photos\/(?:big|medium|small|thumbs)\//

/** Swaps the Reklama5 photo size segment (`big`/`medium`/`small`/`thumbs`). */
export function photoUrlVariant(url: string, size: 'small' | 'medium' | 'big'): string {
  return url.replace(PHOTO_SIZE_SEGMENT, `/photos/${size}/`)
}

/** Builds a low/high image set from a single sanitized photo URL. */
export function imageSetFromUrl(
  url: string | null | undefined,
  highSize: 'medium' | 'big' = 'big',
): AdImageSet | null {
  const value = url?.trim()
  if (!value) return null
  if (!PHOTO_SIZE_SEGMENT.test(value)) return { small: value, big: value }
  return {
    small: photoUrlVariant(value, 'small'),
    big: photoUrlVariant(value, highSize),
  }
}

/** All available image sets for an ad, falling back to its legacy `imageUrl`. */
export function adImageSets(ad: Pick<AdSummary, 'images' | 'imageUrl'>): AdImageSet[] {
  if (ad.images.length > 0) return ad.images
  const fallback = imageSetFromUrl(ad.imageUrl)
  return fallback ? [fallback] : []
}

/** First image set for compact ad thumbnails, tuned to the display size. */
export function adPrimaryImageSet(
  ad: Pick<AdSummary, 'images' | 'imageUrl'>,
  highSize: 'medium' | 'big' = 'big',
): AdImageSet | null {
  const first = ad.images[0]
  if (first) {
    return highSize === 'big'
      ? first
      : { small: first.small, big: photoUrlVariant(first.big, highSize) }
  }
  return imageSetFromUrl(ad.imageUrl, highSize)
}
