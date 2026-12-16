import { Link } from '@tanstack/react-router'
import { Check, Clock, MapPin, Ruler } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'

import { AdActions } from '#/components/AdActions'
import { AdDiscountBadge, AdPriceTag, AdPromoStamp, AdStatusStamps } from '#/components/AdStamps'
import { CategoryVisual } from '#/components/CategoryVisual'
import { GalleryCarousel } from '#/components/gallery/GalleryCarousel'
import { ListingFallback } from '#/components/ListingFallback'
import { SpecLine } from '#/components/SpecPills'
import { getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'
import { formatAdAge } from '#/lib/format'
import { imageSetFromUrl, imageSrcSet, imageVariantUrl } from '#/lib/images'
import { discountPercent, formatPricePerSqm, listingPricePerSqm } from '#/lib/listing-facts'
import { presentAdSpecs } from '#/lib/spec-presentation'
import { buildSpecView } from '#/lib/spec-visuals'
import { useLocalDisplayCurrency } from '#/lib/use-local-store'

interface AdCardProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  className?: string
  showCategory?: boolean
  enrichment?: RowEnrichment | null
  enrichmentLoading?: boolean
  /** Optional lazy action (for example similar listings) placed under the card meta. */
  similarAction?: ReactNode
  /** Localized verified match labels from a similar-listings query (max 4 shown + overflow). */
  similarMatches?: readonly string[]
}

export function AdCard({
  ad,
  locale,
  priority = false,
  className,
  showCategory = true,
  enrichment,
  enrichmentLoading = false,
  similarAction,
  similarMatches,
}: AdCardProps) {
  const displayCurrency = useLocalDisplayCurrency()
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const age = formatAdAge(ad, locale)
  const discount = discountPercent(ad.price)
  const hasDiscount = discount !== null && discount > 0
  const hasStatusCues = ad.badges.company || ad.badges.isNew || ad.badges.urgent
  const pricePerSqm = listingPricePerSqm(ad, enrichment?.specs)
  const specView = useMemo(() => {
    const pills = presentAdSpecs({ specs: ad.specs }, enrichment, locale)
    return buildSpecView(pills, {
      categoryId: ad.categoryId,
      categoryName: ad.categoryName,
      locale,
    })
  }, [ad.specs, ad.categoryId, ad.categoryName, enrichment, locale])
  const hasSpecs = Boolean(specView.identity) || specView.tokens.length > 0
  const matchBadges = similarMatches?.filter((label) => label.trim().length > 0) ?? []
  const visibleMatches = matchBadges.slice(0, 4)
  const hiddenMatchCount = matchBadges.length - visibleMatches.length
  const fallbackImage = ad.images.length === 0 ? imageSetFromUrl(ad.imageUrl) : null
  const fallbackSrcSet = fallbackImage ? imageSrcSet(fallbackImage) : ''

  return (
    <article className={cn('group relative flex min-w-0 flex-col', className)}>
      <div className="rounded-card border-line bg-line relative aspect-[4/3] overflow-hidden border">
        {ad.images.length > 0 ? (
          <GalleryCarousel
            images={ad.images}
            title={ad.title}
            locale={locale}
            priority={priority}
            adId={ad.id}
            arrowVariant="card"
            className="size-full"
            frameClassName="size-full"
            counterClassName="bottom-2.5 left-2.5"
          />
        ) : (
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            tabIndex={-1}
            aria-hidden="true"
            className="block size-full"
          >
            {fallbackImage ? (
              <img
                src={imageVariantUrl(fallbackImage, 'medium')}
                srcSet={fallbackSrcSet || undefined}
                sizes={
                  fallbackSrcSet
                    ? '(min-width: 1280px) 300px, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw'
                    : undefined
                }
                alt=""
                loading={priority ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority={priority ? 'high' : 'auto'}
                className="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
              />
            ) : (
              <ListingFallback
                categoryId={ad.categoryId}
                categoryName={ad.categoryName}
                locale={locale}
                className="transition-transform duration-700 ease-out group-hover:scale-[1.02]"
              />
            )}
          </Link>
        )}

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {ad.badges.promoted && <AdPromoStamp locale={locale} />}
          </div>
          <div className="pointer-events-auto shrink-0">
            <AdActions ad={ad} locale={locale} variant="card" />
          </div>
        </div>

        <div className="absolute right-2.5 bottom-2.5 z-20 max-w-[calc(100%-4.75rem)]">
          <AdPriceTag price={ad.price} locale={locale} displayCurrency={displayCurrency} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-0.5 pt-3 pb-1">
        <div className="text-muted flex items-center justify-between gap-3 text-[11.5px] font-semibold">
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
            <Clock aria-hidden="true" className="size-3 shrink-0" />
            {age}
          </span>
        </div>

        <h3 className="text-ink group-hover:text-cobalt min-h-[2.75em] text-[15.5px] leading-snug font-bold tracking-[-0.01em] transition-colors">
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            className="rounded-sm focus-visible:outline-offset-4"
          >
            <span className="line-clamp-2">{ad.title}</span>
          </Link>
        </h3>

        <SpecLine
          identity={specView.identity}
          tokens={specView.tokens}
          fullTokens={specView.fullTokens}
          locale={locale}
          title={ad.title}
          max={2}
          singleLine
          className="-mt-0.5"
        />

        {visibleMatches.length > 0 && (
          <ul
            aria-label={locale === 'mk' ? 'Совпаѓања по филтри' : 'Matching filters'}
            className="m-0 flex list-none flex-wrap items-center gap-1 p-0"
          >
            {visibleMatches.map((label) => (
              <li
                key={label}
                title={label}
                className="border-ink/10 bg-canvas text-ink/85 inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] leading-snug font-semibold"
              >
                <Check aria-hidden="true" className="text-success size-3 shrink-0" />
                <span className="min-w-0 truncate">{label}</span>
              </li>
            ))}
            {hiddenMatchCount > 0 && (
              <li
                title={matchBadges.slice(4).join(', ')}
                className="border-ink/10 bg-canvas text-muted inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] leading-snug font-bold tabular-nums"
              >
                <span aria-hidden="true">+{hiddenMatchCount}</span>
                <span className="sr-only">
                  {locale === 'mk'
                    ? `Уште ${hiddenMatchCount} совпаѓања`
                    : `${hiddenMatchCount} more matches`}
                </span>
              </li>
            )}
          </ul>
        )}

        {!hasSpecs && enrichmentLoading ? (
          <div className="flex flex-col gap-1.5" aria-hidden="true">
            <span className="bg-line/80 block h-3 w-3/4 animate-pulse rounded-full" />
          </div>
        ) : null}

        {pricePerSqm && (
          <p className="text-muted inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums">
            <Ruler aria-hidden="true" className="size-3 shrink-0" />
            {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
          </p>
        )}

        <div className="text-muted mt-auto flex min-w-0 flex-nowrap items-center gap-x-2.5 pt-1 text-[12px]">
          {ad.cityName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3 shrink-0" />
              <span className="truncate">{ad.cityName}</span>
            </span>
          )}
          {(hasDiscount || hasStatusCues) && (
            <span className="ml-auto inline-flex shrink-0 flex-nowrap items-center gap-x-1.5">
              <AdDiscountBadge price={ad.price} locale={locale} compact />
              <AdStatusStamps badges={ad.badges} locale={locale} className="flex-nowrap gap-1" />
            </span>
          )}
        </div>
        {similarAction && <div className="w-full">{similarAction}</div>}
      </div>
    </article>
  )
}
