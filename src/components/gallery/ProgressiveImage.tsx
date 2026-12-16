import { cn } from '#/lib/cn'
import { usePreloadedImage, type LoadedImageCache } from '#/lib/use-image-upgrade'

/**
 * Two-stage photo: paints the low-res preview immediately and fades in the
 * full-res image once it finished loading and decoding. Visual images use
 * empty `alt` text so browsers never paint a broken/loading alt-text panel
 * over the outgoing slide; the wrapper exposes the accessible image name.
 */
export function ProgressiveImage({
  lowSrc,
  highSrc,
  alt,
  enabled,
  fit = 'cover',
  priority = false,
  cache,
  className,
  imgClassName,
}: {
  lowSrc: string
  highSrc?: string | null
  alt: string
  enabled: boolean
  fit?: 'cover' | 'contain'
  priority?: boolean
  cache?: LoadedImageCache
  className?: string
  imgClassName?: string
}) {
  const fitClass = fit === 'cover' ? 'object-cover' : 'object-contain'
  const baseImageClass = cn('absolute inset-0 size-full', fitClass, imgClassName)
  const sameSource = !highSrc || highSrc === lowSrc
  const loaded = usePreloadedImage(sameSource ? null : highSrc, enabled && !sameSource, cache)

  return (
    <span
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      className={cn('absolute inset-0 block overflow-hidden', className)}
    >
      <img
        src={lowSrc}
        alt=""
        loading={priority ? 'eager' : 'lazy'}
        decoding="sync"
        fetchPriority={priority ? 'high' : 'auto'}
        className={baseImageClass}
      />
      {loaded && highSrc && !sameSource && (
        <img
          src={highSrc}
          alt=""
          aria-hidden="true"
          decoding="sync"
          fetchPriority="low"
          className={cn('animate-image-in', baseImageClass)}
        />
      )}
    </span>
  )
}
