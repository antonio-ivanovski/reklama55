import { Link } from '@tanstack/react-router'
import { ArrowRight, Clock, MapPin, Ruler } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'

import { AdDiscountBadge, AdPriceTag, AdPromoStamp, AdStatusStamps } from '#/components/AdStamps'
import { CategoryVisual } from '#/components/CategoryVisual'
import { RowGallery } from '#/components/RowGallery'
import { SpecLine } from '#/components/SpecPills'
import { getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import { formatPriceInCurrency } from '#/lib/currency'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'
import { formatAdAge } from '#/lib/format'
import { formatPricePerSqm, listingPricePerSqm } from '#/lib/listing-facts'
import { presentAdSpecs } from '#/lib/spec-presentation'
import { buildSpecView } from '#/lib/spec-visuals'
import { useLocalDisplayCurrency } from '#/lib/use-local-store'

interface ListingRowProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  enrichment?: RowEnrichment | null
  enrichmentLoading?: boolean
  showCategory?: boolean
  /** Save/compare controls; rendered in the price rail on desktop and inline on mobile. */
  actions?: ReactNode
  /** Optional lazy action (for example similar listings) placed below the row actions. */
  similarAction?: ReactNode
}

export function ListingRow({
  ad,
  locale,
  priority = false,
  enrichment,
  enrichmentLoading = false,
  showCategory = true,
  actions,
  similarAction,
}: ListingRowProps) {
  const displayCurrency = useLocalDisplayCurrency()
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const age = formatAdAge(ad, locale)
  const hasDiscount = ad.price.previousAmount !== null && ad.price.amount !== null
  const specView = useMemo(() => {
    const pills = presentAdSpecs({ specs: ad.specs }, enrichment, locale)
    return buildSpecView(pills, {
      categoryId: ad.categoryId,
      categoryName: ad.categoryName,
      locale,
    })
  }, [ad.specs, ad.categoryId, ad.categoryName, enrichment, locale])
  const excerpt = enrichment?.descriptionExcerpt ?? null
  const pricePerSqm = listingPricePerSqm(ad, enrichment?.specs)
  const hasStatusCues = ad.badges.company || ad.badges.isNew || ad.badges.urgent

  return (
    <article className="listing-row rounded-card border-line bg-surface shadow-card hover:shadow-lift relative border transition-shadow">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,232px)_minmax(0,1fr)_180px] lg:grid-cols-[292px_minmax(0,1fr)_184px]">
        <div className="order-1 p-3 pb-0 md:col-start-1 md:row-span-3 md:row-start-1 md:p-3.5 md:pr-0">
          <div className="relative">
            <RowGallery
              images={ad.images}
              title={ad.title}
              locale={locale}
              categoryId={ad.categoryId}
              categoryName={ad.categoryName}
              priority={priority}
            />
            {ad.badges.promoted && (
              <AdPromoStamp locale={locale} className="absolute top-2 left-2 z-20" />
            )}
          </div>
        </div>

        <div className="order-2 min-w-0 px-4 pt-3.5 md:col-start-2 md:row-start-1 md:px-5 md:pt-4">
          <div className="text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-semibold">
            {showCategory && categoryLabel && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <CategoryVisual
                  categoryId={ad.categoryId}
                  title={ad.categoryName ?? categoryLabel ?? ''}
                  size="2xs"
                  className="shrink-0"
                />
                <span className="truncate">{categoryLabel}</span>
              </span>
            )}
            {showCategory && categoryLabel && age && <span aria-hidden="true">·</span>}
            {age && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <Clock aria-hidden="true" className="size-3 shrink-0" />
                {age}
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-[16.5px] leading-snug font-bold tracking-[-0.01em] text-balance">
            <Link
              to="/$locale/ad/$adId"
              params={{ locale, adId: String(ad.id) }}
              className="text-ink hover:text-cobalt transition-colors"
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
            max={4}
            className="mt-2"
          />
        </div>

        <div className="border-line/70 md:border-line/70 order-3 flex flex-wrap items-center justify-between gap-3 border-y px-4 py-3 md:col-start-3 md:row-span-3 md:row-start-1 md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:border-y-0 md:border-l md:px-4 md:py-4">
          <div className="flex max-w-full min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 md:flex-col md:items-start md:gap-1.5">
            <AdPriceTag
              price={ad.price}
              locale={locale}
              displayCurrency={displayCurrency}
              variant="rail"
            />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {hasDiscount && ad.price.previousAmount !== null && (
                <span className="text-muted text-[11px] font-semibold tabular-nums line-through">
                  {formatPriceInCurrency(
                    { ...ad.price, amount: ad.price.previousAmount, previousAmount: null },
                    locale,
                    displayCurrency,
                  )}
                </span>
              )}
              <AdDiscountBadge price={ad.price} locale={locale} />
            </div>
            {pricePerSqm && (
              <span className="text-muted inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums">
                <Ruler aria-hidden="true" className="size-3 shrink-0" />
                {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
              </span>
            )}
          </div>

          {actions && <div className="flex items-center gap-1.5 md:mt-1">{actions}</div>}

          {similarAction && <div className="w-full md:mt-1">{similarAction}</div>}

          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            className="border-line text-ink hover:border-ink hover:bg-canvas mt-auto hidden h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-bold transition-colors md:inline-flex"
          >
            {locale === 'mk' ? 'Види детали' : 'View details'}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>

        <div className="order-4 flex min-w-0 flex-col px-4 pt-2.5 md:col-start-2 md:row-start-2 md:px-5 md:pt-2">
          {excerpt ? (
            <p className="text-muted line-clamp-2 text-[13px] leading-relaxed">{excerpt}</p>
          ) : enrichmentLoading ? (
            <div className="flex flex-col gap-1.5" aria-hidden="true">
              <span className="bg-line/80 block h-3 w-full animate-pulse rounded-full" />
              <span className="bg-line/80 block h-3 w-2/3 animate-pulse rounded-full" />
            </div>
          ) : null}
        </div>

        <div className="text-muted order-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pt-2 pb-4 text-[12px] md:col-start-2 md:row-start-3 md:px-5 md:pb-4">
          {ad.cityName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3 shrink-0" />
              <span className="truncate">{ad.cityName}</span>
            </span>
          )}
          {ad.cityName && hasStatusCues && <span aria-hidden="true">·</span>}
          <AdStatusStamps badges={ad.badges} locale={locale} />
        </div>
      </div>
    </article>
  )
}
