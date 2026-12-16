import { Link } from '@tanstack/react-router'
import { Clock, MapPin, Ruler } from 'lucide-react'

import { AdActions } from '#/components/AdActions'
import { AdPriceTag, AdPromoStamp, AdStatusStamps } from '#/components/AdStamps'
import { CategoryVisual } from '#/components/CategoryVisual'
import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { SpecIdentityLine, SpecTiles } from '#/components/SpecPills'
import { getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import { useDisplayCurrency } from '#/lib/currency'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'
import { formatAdAge } from '#/lib/format'
import { formatPricePerSqm, isPostedToday, listingPricePerSqm } from '#/lib/listing-facts'
import { presentAdSpecs } from '#/lib/spec-presentation'
import { buildSpecView } from '#/lib/spec-visuals'

interface AdCardProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  className?: string
  showCategory?: boolean
  enrichment?: RowEnrichment | null
  enrichmentLoading?: boolean
}

export function AdCard({
  ad,
  locale,
  priority = false,
  className,
  showCategory = true,
  enrichment,
  enrichmentLoading = false,
}: AdCardProps) {
  const displayCurrency = useDisplayCurrency()
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const age = formatAdAge(ad, locale)
  const hasDiscount = ad.price.previousAmount !== null && ad.price.amount !== null
  const pricePerSqm = listingPricePerSqm(ad)
  const postedToday = !ad.badges.isNew && isPostedToday(ad.publishedAt)
  const pills = presentAdSpecs({ specs: ad.specs }, enrichment, locale)
  const specView = buildSpecView(pills, {
    categoryId: ad.categoryId,
    categoryName: ad.categoryName,
    locale,
  })

  return (
    <article className={cn('group relative flex min-w-0 flex-col', className)}>
      <div className="rounded-card border-ink/10 bg-line relative aspect-[4/3] overflow-hidden border">
        {ad.images.length > 0 ? (
          <GalleryCarousel
            images={ad.images}
            title={ad.title}
            locale={locale}
            priority={priority}
            adId={ad.id}
            className="size-full"
            frameClassName="size-full"
            counterClassName="bottom-3 left-3"
          />
        ) : (
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            tabIndex={-1}
            aria-hidden="true"
            className="block size-full"
          >
            {ad.imageUrl ? (
              <img
                src={ad.imageUrl}
                alt=""
                loading={priority ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={priority ? 'high' : 'auto'}
                className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
              />
            ) : (
              <span className="pattern-grid bg-mintblock/50 block size-full transition-transform duration-700 group-hover:scale-[1.02]" />
            )}
          </Link>
        )}

        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {ad.badges.promoted && <AdPromoStamp locale={locale} />}
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-1.5">
            <AdActions ad={ad} locale={locale} variant="card" />
          </div>
        </div>

        <div className="absolute right-3 bottom-3 z-20 origin-bottom-right transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:rotate-0">
          <AdPriceTag price={ad.price} locale={locale} displayCurrency={displayCurrency} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 px-1 pt-3.5 pb-1">
        <div className="text-muted flex items-center justify-between gap-3 text-[12px] font-semibold">
          <span className="inline-flex min-w-0 items-center gap-1">
            {showCategory && categoryLabel ? (
              <>
                <CategoryVisual
                  categoryId={ad.categoryId}
                  title={ad.categoryName ?? categoryLabel ?? ''}
                  size="2xs"
                  className="shrink-0"
                />
                <span className="truncate">{categoryLabel}</span>
              </>
            ) : (
              formatAdAge(ad, locale)
            )}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1">
            <Clock aria-hidden="true" className="size-3.5 shrink-0" />
            {age}
          </span>
        </div>

        <h3 className="text-ink group-hover:text-cobalt text-[16px] leading-snug font-bold tracking-[-0.01em] transition-colors">
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            className="rounded-sm focus-visible:outline-offset-4"
          >
            <span className="line-clamp-2">{ad.title}</span>
          </Link>
        </h3>

        <SpecIdentityLine identity={specView.identity} compact className="-mt-0.5" />

        {specView.tokens.length > 0 ? (
          <SpecTiles tokens={specView.tokens} locale={locale} max={2} variant="compact" />
        ) : enrichmentLoading && !specView.identity ? (
          <div className="flex flex-col gap-1.5" aria-hidden="true">
            <span className="bg-line/80 block h-8 w-full animate-pulse rounded-lg" />
          </div>
        ) : null}

        {pricePerSqm && (
          <p className="text-muted inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums">
            <Ruler aria-hidden="true" className="size-3.5 shrink-0" />
            {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
          </p>
        )}

        <div className="text-muted mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-[13px]">
          {ad.cityName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              <span className="truncate">{ad.cityName}</span>
            </span>
          )}
          <AdStatusStamps
            badges={ad.badges}
            price={ad.price}
            locale={locale}
            postedToday={postedToday}
            hasDiscount={hasDiscount}
          />
        </div>
      </div>
    </article>
  )
}
