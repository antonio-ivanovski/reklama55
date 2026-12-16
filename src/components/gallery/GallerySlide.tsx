import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import type { GalleryDirection } from '#/components/gallery/use-gallery'
import { cn } from '#/lib/cn'
import type { AdImageSet } from '#/lib/domain'
import { imageVariantUrl } from '#/lib/images'
import type { LoadedImageCache } from '#/lib/use-image-upgrade'

const MOTION_CLASS: Record<GalleryDirection, string | undefined> = {
  next: 'motion-safe:animate-gallery-next',
  prev: 'motion-safe:animate-gallery-prev',
  none: undefined,
}

/**
 * Stacked gallery stage: the outgoing slide stays visible underneath while the
 * active slide fades/slides in with the fast preview and upgrades to full-res.
 * Slides are keyed by image URL so an active DOM node is preserved when it
 * becomes the outgoing layer (no image remount, no loading flash).
 */
export function GallerySlideStack({
  images,
  activeIndex,
  previousIndex,
  direction,
  alt,
  enabled,
  fit = 'cover',
  priority = false,
  cache,
  imgClassName,
}: {
  images: AdImageSet[]
  activeIndex: number
  previousIndex: number | null
  direction: GalleryDirection
  alt: string
  enabled: boolean
  fit?: 'cover' | 'contain'
  priority?: boolean
  cache?: LoadedImageCache
  imgClassName?: string
}) {
  const current = images[activeIndex]
  if (!current) return null

  const candidate =
    previousIndex != null && previousIndex !== activeIndex ? images[previousIndex] : undefined
  const previous = candidate && candidate.big !== current.big ? candidate : undefined

  return (
    <>
      {previous && (
        <span
          key={previous.big}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 block"
        >
          <ProgressiveImage
            lowSrc={imageVariantUrl(previous, 'medium')}
            highSrc={previous.big}
            alt=""
            enabled={enabled}
            fit={fit}
            priority={false}
            cache={cache}
            imgClassName={imgClassName}
          />
        </span>
      )}
      <span key={current.big} className={cn('absolute inset-0 block', MOTION_CLASS[direction])}>
        <ProgressiveImage
          lowSrc={imageVariantUrl(current, 'medium')}
          highSrc={current.big}
          alt={alt}
          enabled={enabled}
          fit={fit}
          priority={priority}
          cache={cache}
          imgClassName={imgClassName}
        />
      </span>
    </>
  )
}
