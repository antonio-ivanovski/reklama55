import type { ReactNode } from 'react'

import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { ListingFallback } from '#/components/ListingFallback'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'
import { isSaveDataEnabled, useNearViewport } from '#/lib/use-image-upgrade'

/**
 * Shared progressive thumbnail for non-gallery ad surfaces (saved, compare,
 * recently viewed, account lists). Uses the same low-res → high-res contract
 * as the galleries without carousel controls.
 */
export function AdThumbnail({
  image,
  alt = '',
  className,
  imgClassName,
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
  priority?: boolean
  fit?: 'cover' | 'contain'
  fallback?: ReactNode
  categoryId?: number | null
  categoryName?: string | null
  locale?: Locale
}) {
  const { ref, near } = useNearViewport<HTMLSpanElement>(priority)
  const enabled = priority || (near && !isSaveDataEnabled())

  return (
    <span ref={ref} className={cn('relative block overflow-hidden', className)}>
      {image ? (
        <ProgressiveImage
          lowSrc={image.small}
          highSrc={image.big}
          alt={alt}
          enabled={enabled}
          priority={priority}
          fit={fit}
          imgClassName={imgClassName}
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
