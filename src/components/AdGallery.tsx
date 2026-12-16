import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { ListingFallback } from '#/components/ListingFallback'
import type { AdImageSet, Locale } from '#/lib/domain'

interface AdGalleryProps {
  images: AdImageSet[]
  title: string
  locale: Locale
  categoryId?: number | null
  categoryName?: string | null
}

export function AdGallery({ images, title, locale, categoryId, categoryName }: AdGalleryProps) {
  if (images.length === 0) {
    return (
      <div className="border-line rounded-card aspect-[4/3] w-full overflow-hidden border sm:aspect-[16/10]">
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
      priority
      className="gap-3"
      frameClassName="rounded-card border-line bg-ink aspect-[4/3] overflow-hidden border sm:aspect-[16/10]"
      fit="contain"
      backdrop
      zoomHint
      zoomHintClassName="right-3 bottom-3"
      thumbnails
      thumbnailSize="md"
      thumbnailsClassName="gap-2 pb-1"
      counterClassName="bottom-3 left-3"
      sizes="(min-width: 1280px) 760px, (min-width: 1024px) calc(100vw - 430px), 100vw"
      highRes
    />
  )
}
