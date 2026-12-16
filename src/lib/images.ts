import type { AdImageSet, AdSummary } from './domain'

const PHOTO_SIZE_SEGMENT = /\/photos\/(?:big|medium|small|thumbs)\//

export type AdImageSize = 'small' | 'medium' | 'big'

/**
 * Observed widest dimensions for the upstream fixed photo variants (landscape;
 * portrait files are narrower: 56/112/360). They only guide `srcset`/`sizes`
 * selection; the browser downloads one chosen variant. `big` is the largest
 * variant Reklama5 serves.
 */
export const IMAGE_VARIANT_WIDTHS: Record<AdImageSize, number> = {
  small: 100,
  medium: 200,
  big: 640,
}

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

/**
 * Resolves one size variant for a normalized image set. `medium` is derived
 * from the stored URLs so public API shapes stay `{ small, big }`.
 */
export function imageVariantUrl(
  image: Pick<AdImageSet, 'small' | 'big'>,
  size: AdImageSize,
): string {
  if (size === 'small') return image.small
  if (size === 'big') return image.big
  if (image.big !== image.small) {
    const fromBig = photoUrlVariant(image.big, 'medium')
    if (fromBig !== image.big) return fromBig
  }
  const fromSmall = photoUrlVariant(image.small, 'medium')
  return fromSmall !== image.small ? fromSmall : image.big
}

/**
 * Builds a responsive `srcset` from the requested variants. Duplicate URLs
 * (unsized fallback images) collapse into an empty string so callers can omit
 * `srcset` and render a plain single-source image.
 */
export function imageSrcSet(
  image: Pick<AdImageSet, 'small' | 'big'>,
  sizes: readonly AdImageSize[] = ['small', 'medium', 'big'],
): string {
  const seen = new Set<string>()
  const entries: string[] = []
  for (const size of sizes) {
    const url = imageVariantUrl(image, size)
    if (seen.has(url)) continue
    seen.add(url)
    entries.push(`${url} ${IMAGE_VARIANT_WIDTHS[size]}w`)
  }
  return entries.length > 1 ? entries.join(', ') : ''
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
