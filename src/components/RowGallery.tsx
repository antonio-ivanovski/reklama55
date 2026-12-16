import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'

export function RowGallery({
  images,
  title,
  locale,
  priority = false,
  className,
}: {
  images: AdImageSet[]
  title: string
  locale: Locale
  priority?: boolean
  className?: string
}) {
  if (images.length === 0) {
    return (
      <div
        className={cn(
          'pattern-grid bg-mintblock/50 border-ink/10 relative aspect-[4/3] w-full overflow-hidden rounded-2xl border',
          className,
        )}
      >
        <span className="sr-only">{title}</span>
      </div>
    )
  }

  return (
    <GalleryCarousel
      images={images}
      title={title}
      locale={locale}
      priority={priority}
      className={cn('gap-2', className)}
      frameClassName="border-ink/10 bg-line aspect-[4/3] rounded-2xl border"
      zoomHint
      zoomHintClassName="right-2 bottom-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      thumbnails
      thumbnailSize="sm"
      thumbnailsClassName="hidden md:flex"
    />
  )
}
