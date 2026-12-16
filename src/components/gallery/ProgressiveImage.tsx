import { cn } from '#/lib/cn'
import { usePreloadedImage } from '#/lib/use-image-upgrade'

type LoadedImageCache = { current: Set<string> | null }

export function ProgressiveImage({
  lowSrc,
  highSrc,
  srcSet,
  sizes,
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
  /** Responsive candidates; when present the browser picks one source natively. */
  srcSet?: string
  sizes?: string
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
  const responsive = Boolean(srcSet && srcSet.trim())
  const sameSource = !highSrc || highSrc === lowSrc
  const loaded = usePreloadedImage(
    responsive || sameSource ? null : highSrc,
    !responsive && enabled && !sameSource,
    cache,
  )

  if (responsive) {
    return (
      <span className={cn('absolute inset-0 block overflow-hidden', className)}>
        <img
          src={lowSrc}
          srcSet={srcSet}
          sizes={sizes}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          className={baseImageClass}
        />
      </span>
    )
  }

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
      {loaded && highSrc && (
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
