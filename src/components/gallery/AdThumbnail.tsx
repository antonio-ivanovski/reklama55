import type { ReactNode } from 'react'

import { ListingFallback } from '#/components/ListingFallback'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { imageSrcSet, imageVariantUrl } from '#/lib/images'

/**
 * Shared responsive thumbnail for non-gallery ad surfaces (saved, compare,
 * recently viewed, account lists). The browser picks the smallest adequate
 * source natively: tiny thumbnails stay on small/medium, larger tiles can use
 * the full-resolution big variant.
 */
export function AdThumbnail({
  image,
  alt = '',
  className,
  imgClassName,
  sizes = '180px',
  priority = false,
  fit = 'cover',
  fallback,
  categoryId,
  categoryName,
  locale = 'mk',
}: {
  image: AdImageSet | null
  alt?: string
  className?: string
  imgClassName?: string
  sizes?: string
  priority?: boolean
  fit?: 'cover' | 'contain'
  fallback?: ReactNode
  categoryId?: number | null
  categoryName?: string | null
  locale?: Locale
}) {
  const fitClass = fit === 'cover' ? 'object-cover' : 'object-contain'
  const srcSet = image ? imageSrcSet(image) : ''

  return (
    <span className={cn('relative block overflow-hidden', className)}>
      {image ? (
        <img
          src={imageVariantUrl(image, 'small')}
          srcSet={srcSet || undefined}
          sizes={srcSet ? sizes : undefined}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          className={cn('absolute inset-0 size-full', fitClass, imgClassName)}
        />
      ) : (
        (fallback ?? (
          <ListingFallback
            variant="compact"
            categoryId={categoryId}
            categoryName={categoryName}
            locale={locale}
          />
        ))
      )}
    </span>
  )
}
