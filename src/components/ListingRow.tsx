import { Link } from '@tanstack/react-router'
import { Clock, MapPin, Ruler } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'

import { AdActions, type AdOverflowSimilarAction } from '#/components/AdActions'
import { AdDiscountBadge, AdPriceTag, AdPromoStamp, AdStatusStamps } from '#/components/AdStamps'
import { RowGallery } from '#/components/RowGallery'
import { SpecLine } from '#/components/SpecPills'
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
  /** Test-only slot that replaces the default row actions. */
  actions?: ReactNode
  /** Optional lazy action (for example similar listings) placed in the row overflow panel. */
  similarAction?: AdOverflowSimilarAction
}

export function ListingRow({
  ad,
  locale,
  priority = false,
  enrichment,
  actions,
  similarAction,
}: ListingRowProps) {
  const displayCurrency = useLocalDisplayCurrency()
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
  const pricePerSqm = listingPricePerSqm(ad, enrichment?.specs)
  const hasStatusCues = ad.badges.company || ad.badges.isNew || ad.badges.urgent

  return (
    <article className="listing-row rounded-card border-line bg-surface shadow-card hover:shadow-lift relative border transition-shadow">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,232px)_minmax(0,1fr)_196px] lg:grid-cols-[292px_minmax(0,1fr)_204px]">
        <div className="order-1 p-3 pb-0 md:col-start-1 md:row-span-2 md:row-start-1 md:p-3.5 md:pr-0">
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
          <h3 className="text-[16.5px] leading-snug font-bold tracking-[-0.01em] text-balance">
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

        <div className="border-line/70 order-3 flex flex-wrap items-center justify-between gap-3 border-y px-4 py-3 md:col-start-3 md:row-span-2 md:row-start-1 md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:border-y-0 md:border-l md:px-4 md:py-4">
          <div className="flex max-w-full min-w-0 flex-col items-start gap-1.5">
            <AdPriceTag
              price={ad.price}
              locale={locale}
              displayCurrency={displayCurrency}
              variant="rail"
            />
            {hasDiscount && ad.price.previousAmount !== null && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-muted text-[11.5px] font-semibold tabular-nums line-through">
                  {formatPriceInCurrency(
                    { ...ad.price, amount: ad.price.previousAmount, previousAmount: null },
                    locale,
                    displayCurrency,
                  )}
                </span>
                <AdDiscountBadge price={ad.price} locale={locale} />
              </div>
            )}
            {pricePerSqm && (
              <span className="text-muted inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums">
                <Ruler aria-hidden="true" className="size-3 shrink-0" />
                {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
              </span>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5 md:mt-1 md:ml-0">
            {actions ?? (
              <AdActions ad={ad} locale={locale} variant="row" similarAction={similarAction} />
            )}
          </div>
        </div>

        <div className="text-muted order-5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pt-2 pb-4 text-[12px] md:col-start-2 md:row-start-2 md:px-5 md:pt-1 md:pb-4">
          {ad.cityName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3 shrink-0" />
              <span className="truncate">{ad.cityName}</span>
            </span>
          )}
          {ad.cityName && age && <span aria-hidden="true">·</span>}
          {age && (
            <span className="inline-flex shrink-0 items-center gap-1">
              <Clock aria-hidden="true" className="size-3 shrink-0" />
              {age}
            </span>
          )}
          {(ad.cityName || age) && hasStatusCues && <span aria-hidden="true">·</span>}
          <AdStatusStamps badges={ad.badges} locale={locale} />
        </div>
      </div>
    </article>
  )
}
