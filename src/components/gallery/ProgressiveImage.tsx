import { cn } from '#/lib/cn'
import { usePreloadedImage } from '#/lib/use-image-upgrade'

type LoadedImageCache = { current: Set<string> | null }

/**
 * Two-stage photo: paints the low-res preview immediately and fades in the
 * full-res image only after it has preloaded completely.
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
    <span className={cn('absolute inset-0 block overflow-hidden', className)}>
      <img
        src={lowSrc}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        className={baseImageClass}
      />
      {loaded && highSrc && !sameSource && (
        <img
          src={highSrc}
          alt=""
          aria-hidden="true"
          decoding="async"
          fetchPriority="low"
          className={cn('animate-image-in', baseImageClass)}
        />
      )}
    </span>
  )
}
