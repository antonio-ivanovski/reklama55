import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { ListingFallback } from '#/components/ListingFallback'
import { cn } from '#/lib/cn'
import type { AdImageSet, Locale } from '#/lib/domain'

export function RowGallery({
  images,
  title,
  locale,
  categoryId,
  categoryName,
  priority = false,
  className,
}: {
  images: AdImageSet[]
  title: string
  locale: Locale
  categoryId?: number | null
  categoryName?: string | null
  priority?: boolean
  className?: string
}) {
  if (images.length === 0) {
    return (
      <div
        className={cn(
          'border-line aspect-[4/3] w-full overflow-hidden rounded-card border',
          className,
        )}
      >
        <ListingFallback categoryId={categoryId} categoryName={categoryName} locale={locale} />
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
      frameClassName="border-line bg-line aspect-[4/3] rounded-card border overflow-hidden"
      sizes="(min-width: 1024px) 292px, (min-width: 768px) 232px, calc(100vw - 24px)"
      zoomHint
      zoomHintClassName="right-2 bottom-2 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
    />
  )
}
