import type { ReactNode } from 'react'

import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { cn } from '#/lib/cn'
import type { AdImageSet } from '#/lib/domain'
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
}: {
  image: AdImageSet | null
  alt?: string
  className?: string
  imgClassName?: string
  priority?: boolean
  fit?: 'cover' | 'contain'
  fallback?: ReactNode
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
        (fallback ?? <span className="pattern-grid bg-mintblock/50 block size-full" />)
      )}
    </span>
  )
}
