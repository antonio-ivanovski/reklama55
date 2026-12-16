import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Banknote,
  Building2,
  Clock,
  HandCoins,
  MapPin,
  Ruler,
  Sparkles,
  TrendingDown,
  Zap,
} from 'lucide-react'
import type { ReactNode } from 'react'

import { CategoryIcon } from '#/components/CategoryIcon'
import { RowGallery } from '#/components/RowGallery'
import { SpecPills } from '#/components/SpecPills'
import { categoryIconFor, getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { AdSummary, Locale, RowEnrichment } from '#/lib/domain'
import { formatAdAge } from '#/lib/format'
import { t } from '#/lib/i18n'
import { formatPricePerSqm, isPostedToday, listingPricePerSqm } from '#/lib/listing-facts'
import { presentAdSpecs } from '#/lib/spec-presentation'

interface ListingRowProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  enrichment?: RowEnrichment | null
  enrichmentLoading?: boolean
  showCategory?: boolean
  /** Save/compare controls; rendered in the price rail on desktop and inline on mobile. */
  actions?: ReactNode
}

export function ListingRow({
  ad,
  locale,
  priority = false,
  enrichment,
  enrichmentLoading = false,
  showCategory = true,
  actions,
}: ListingRowProps) {
  const displayCurrency = useDisplayCurrency()
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const categoryIcon = categoryIconFor(ad.categoryId, ad.categoryName ?? categoryLabel ?? '').icon
  const age = formatAdAge(ad, locale)
  const hasDiscount = ad.price.previousAmount !== null && ad.price.amount !== null
  const pills = presentAdSpecs(ad, enrichment, locale)
  const excerpt = enrichment?.descriptionExcerpt ?? null
  const pricePerSqm = listingPricePerSqm(ad, enrichment?.specs)
  const PriceIcon = ad.price.kind === 'negotiable' ? HandCoins : Banknote
  const postedToday = !ad.badges.isNew && isPostedToday(ad.publishedAt)

  return (
    <article className="listing-row rounded-card border-ink/10 bg-surface shadow-card hover:shadow-lift relative border transition-shadow">
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)_168px] lg:grid-cols-[300px_minmax(0,1fr)_176px]">
        <div className="order-1 p-3 pb-0 md:col-start-1 md:row-span-3 md:row-start-1 md:p-4 md:pr-0">
          <div className="relative">
            <RowGallery
              images={ad.images}
              imageCount={ad.imageCount}
              title={ad.title}
              locale={locale}
              priority={priority}
            />
            {ad.badges.promoted && (
              <span className="border-ink bg-butter text-ink shadow-tag pointer-events-none absolute top-2 left-2 z-20 inline-flex -rotate-2 items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-wide uppercase">
                <Sparkles aria-hidden="true" className="size-3 shrink-0" />
                {t(locale, 'ad.promoted')}
              </span>
            )}
          </div>
        </div>

        <div className="order-2 min-w-0 px-4 pt-3.5 md:col-start-2 md:row-start-1 md:px-5 md:pt-4">
          <div className="text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] font-semibold">
            {showCategory && categoryLabel && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <CategoryIcon name={categoryIcon} className="size-3.5 shrink-0" />
                <span className="truncate">{categoryLabel}</span>
              </span>
            )}
            {showCategory && categoryLabel && age && <span aria-hidden="true">·</span>}
            {age && (
              <span className="inline-flex shrink-0 items-center gap-1">
                <Clock aria-hidden="true" className="size-3.5 shrink-0" />
                {age}
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-[17px] leading-snug font-bold tracking-[-0.01em] text-balance">
            <Link
              to="/$locale/ad/$adId"
              params={{ locale, adId: String(ad.id) }}
              className="text-ink hover:text-cobalt transition-colors"
            >
              <span className="line-clamp-2">{ad.title}</span>
            </Link>
          </h3>
        </div>

        <div className="border-line/70 md:border-line/70 order-3 flex flex-wrap items-center justify-between gap-3 border-y px-4 py-3 md:col-start-3 md:row-span-3 md:row-start-1 md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:border-y-0 md:border-l md:px-4 md:py-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:flex-col md:items-start md:gap-1.5">
            <span className="rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex w-fit origin-left -rotate-2 items-center gap-1.5 border-2 px-3 py-1.5 text-[18px] leading-none font-extrabold tabular-nums">
              <PriceIcon aria-hidden="true" className="size-4 shrink-0" />
              {formatPriceInCurrency(ad.price, locale, displayCurrency)}
            </span>
            {pricePerSqm && (
              <span className="text-muted inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums">
                <Ruler aria-hidden="true" className="size-3 shrink-0" />
                {formatPricePerSqm(pricePerSqm, locale, displayCurrency)}
              </span>
            )}
            {hasDiscount && ad.price.previousAmount !== null && (
              <span className="text-muted inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums line-through">
                <TrendingDown aria-hidden="true" className="size-3 shrink-0" />
                {formatPriceInCurrency(
                  { ...ad.price, amount: ad.price.previousAmount, previousAmount: null },
                  locale,
                  displayCurrency,
                )}
              </span>
            )}
          </div>

          {actions && <div className="flex items-center gap-1.5">{actions}</div>}

          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(ad.id) }}
            className="text-ink hover:bg-canvas border-line mt-auto hidden h-10 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition-colors md:inline-flex"
          >
            {locale === 'mk' ? 'Види детали' : 'View details'}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <div className="order-4 flex min-w-0 flex-col gap-2 px-4 pt-3 md:col-start-2 md:row-start-2 md:px-5 md:pt-2">
          <SpecPills pills={pills} locale={locale} max={4} />
          {excerpt ? (
            <p className="text-muted line-clamp-2 min-h-[36px] text-[13px] leading-relaxed">
              {excerpt}
            </p>
          ) : enrichmentLoading ? (
            <div className="flex min-h-[36px] flex-col gap-1.5" aria-hidden="true">
              <span className="bg-line/80 block h-3 w-full animate-pulse rounded-full" />
              <span className="bg-line/80 block h-3 w-2/3 animate-pulse rounded-full" />
            </div>
          ) : null}
        </div>

        <div className="text-muted order-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 pt-2 pb-4 text-[13px] md:col-start-2 md:row-start-3 md:px-5 md:pb-4">
          {ad.cityName && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              <span className="truncate">{ad.cityName}</span>
            </span>
          )}
          {ad.badges.company && (
            <span className="inline-flex items-center gap-1">
              <Building2 aria-hidden="true" className="size-3.5" />
              {t(locale, 'ad.company')}
            </span>
          )}
          {ad.badges.isNew && (
            <span className="text-ink bg-mintblock/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold">
              <Sparkles aria-hidden="true" className="size-3 shrink-0" />
              {t(locale, 'ad.new')}
            </span>
          )}
          {postedToday && (
            <span className="text-ink bg-mintblock/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold">
              <Clock aria-hidden="true" className="size-3 shrink-0" />
              {locale === 'mk' ? 'Ново денес' : 'New today'}
            </span>
          )}
          {ad.badges.urgent && (
            <span className="bg-signal text-ink inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold">
              <Zap aria-hidden="true" className="size-3 shrink-0" />
              {t(locale, 'ad.urgent')}
            </span>
          )}
          {hasDiscount && (
            <span className="text-success inline-flex items-center gap-1 font-semibold">
              <TrendingDown aria-hidden="true" className="size-3.5 shrink-0" />
              {locale === 'mk' ? 'Намалена цена' : 'Price drop'}
            </span>
          )}
        </div>
      </div>
    </article>
  )
}
