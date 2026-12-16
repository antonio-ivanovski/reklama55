import { Clock, MapPin, Tag } from 'lucide-react'

import { AdPriceTag } from '#/components/AdStamps'
import { ListingFallback } from '#/components/ListingFallback'
import { useDisplayCurrency } from '#/lib/currency'
import type { Locale, SellerAdPreview } from '#/lib/domain'
import { imageSrcSet, imageSetFromUrl, imageVariantUrl } from '#/lib/images'

/** Compact grid card for a seller's listings on the seller profile page. */
export function SellerAdCard({ ad, locale }: { ad: SellerAdPreview; locale: Locale }) {
  const displayCurrency = useDisplayCurrency()
  const imageSet = imageSetFromUrl(ad.imageUrl, 'big')
  const srcSet = imageSet ? imageSrcSet(imageSet) : ''
  const src = imageSet ? imageVariantUrl(imageSet, 'medium') : null

  return (
    <article className="group relative flex min-w-0 flex-col">
      <a
        href={`/${locale}/ad/${ad.id}`}
        className="rounded-card block focus-visible:outline-offset-4"
      >
        <div className="rounded-card border-line bg-line relative aspect-[4/3] overflow-hidden border">
          {src ? (
            <img
              src={src}
              srcSet={srcSet || undefined}
              sizes={
                srcSet
                  ? '(min-width: 1280px) 300px, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw'
                  : undefined
              }
              alt=""
              width={640}
              height={480}
              loading="lazy"
              decoding="async"
              className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
            />
          ) : (
            <ListingFallback
              locale={locale}
              categoryName={ad.categoryName}
              className="transition-transform duration-700 ease-out group-hover:scale-[1.02]"
            />
          )}
          <div className="absolute right-2.5 bottom-2.5 z-20 max-w-[calc(100%-1.25rem)]">
            <AdPriceTag price={ad.price} locale={locale} displayCurrency={displayCurrency} />
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-2 px-0.5 pt-3 pb-1">
          {ad.categoryName && (
            <span className="text-muted inline-flex min-w-0 items-center gap-1 text-[11.5px] font-semibold">
              <Tag aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{ad.categoryName}</span>
            </span>
          )}
          <h3 className="text-ink group-hover:text-cobalt min-h-[2.75em] text-[15.5px] leading-snug font-bold tracking-[-0.01em] transition-colors">
            <span className="line-clamp-2">{ad.title}</span>
          </h3>
          <div className="text-muted mt-auto flex min-w-0 items-center gap-x-2.5 pt-1 text-[12px]">
            {ad.cityName && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <MapPin aria-hidden="true" className="text-cobalt size-3 shrink-0" />
                <span className="truncate">{ad.cityName}</span>
              </span>
            )}
            {ad.dateLabel && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <Clock aria-hidden="true" className="size-3 shrink-0" />
                {ad.dateLabel}
              </span>
            )}
          </div>
        </div>
      </a>
    </article>
  )
}
