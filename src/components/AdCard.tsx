import { Link } from '@tanstack/react-router'
import {
  Banknote,
  Clock,
  HandCoins,
  Images,
  MapPin,
  Ruler,
  Sparkles,
  TrendingDown,
  Zap,
  ZoomIn,
} from 'lucide-react'

import { AdActions } from '#/components/AdActions'
import { CategoryIcon } from '#/components/CategoryIcon'
import { ProgressiveImage } from '#/components/gallery/ProgressiveImage'
import { categoryIconFor, getCuratedCategory, curatedCategoryTitle } from '#/lib/catalog'
import { cn } from '#/lib/cn'
import { formatPriceInCurrency, useDisplayCurrency } from '#/lib/currency'
import type { AdSummary, Locale } from '#/lib/domain'
import { formatAdAge } from '#/lib/format'
import { t } from '#/lib/i18n'
import { formatPricePerSqm, isPostedToday, listingPricePerSqm } from '#/lib/listing-facts'
import { isSaveDataEnabled, useNearViewport } from '#/lib/use-image-upgrade'

interface AdCardProps {
  ad: AdSummary
  locale: Locale
  priority?: boolean
  className?: string
  showCategory?: boolean
}

export function AdCard({
  ad,
  locale,
  priority = false,
  className,
  showCategory = true,
}: AdCardProps) {
  const displayCurrency = useDisplayCurrency()
  const curated = getCuratedCategory(ad.categoryId)
  const categoryLabel = curated ? curatedCategoryTitle(curated, locale) : (ad.categoryName ?? null)
  const categoryIcon = categoryIconFor(ad.categoryId, ad.categoryName ?? categoryLabel ?? '').icon
  const age = formatAdAge(ad, locale)
  const hasDiscount = ad.price.previousAmount !== null && ad.price.amount !== null
  const pricePerSqm = listingPricePerSqm(ad)
  const PriceIcon = ad.price.kind === 'negotiable' ? HandCoins : Banknote
  const postedToday = !ad.badges.isNew && isPostedToday(ad.publishedAt)
  const primaryImage = ad.images[0]
  const lowImageSrc = primaryImage?.small ?? ad.imageUrl
  const highImageSrc = ad.imageUrl ?? primaryImage?.big ?? null
  const { ref: imageRef, near } = useNearViewport(priority)
  const upgradeEnabled = priority || (near && !isSaveDataEnabled())

  return (
    <article className={cn('group relative flex min-w-0 flex-col', className)}>
      <div
        ref={imageRef}
        className="rounded-card border-ink/10 bg-line relative aspect-[4/3] overflow-hidden border"
      >
        <Link
          to="/$locale/ad/$adId"
          params={{ locale, adId: String(ad.id) }}
          tabIndex={-1}
          aria-hidden="true"
          className="relative block size-full"
        >
          {lowImageSrc ? (
            <ProgressiveImage
              lowSrc={lowImageSrc}
              highSrc={highImageSrc}
              alt=""
              enabled={upgradeEnabled}
              priority={priority}
              imgClassName="transition-transform duration-700 ease-out group-hover:scale-[1.035]"
            />
          ) : (
            <span className="pattern-grid bg-mintblock/50 block size-full transition-transform duration-700 group-hover:scale-[1.02]" />
          )}
        </Link>

        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {ad.badges.promoted && (
              <span className="border-ink bg-butter text-ink shadow-tag inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-wide uppercase">
                <Sparkles aria-hidden="true" className="size-3 shrink-0" />
                {t(locale, 'ad.promoted')}
              </span>
            )}
            {ad.badges.isNew && (
              <span className="border-ink/15 bg-surface/95 text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold">
                <Sparkles aria-hidden="true" className="size-3 shrink-0" />
                {t(locale, 'ad.new')}
              </span>
            )}
            {postedToday && (
              <span className="border-ink/15 bg-mintblock text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold">
                <Clock aria-hidden="true" className="size-3 shrink-0" />
                {locale === 'mk' ? 'Ново денес' : 'New today'}
              </span>
            )}
            {ad.badges.urgent && (
              <span className="bg-signal text-ink inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold">
                <Zap aria-hidden="true" className="size-3 shrink-0" />
                {t(locale, 'ad.urgent')}
              </span>
            )}
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-1.5">
            <AdActions ad={ad} locale={locale} variant="card" />
            {ad.imageCount > 1 && (
              <span className="bg-ink/75 inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                <Images aria-hidden="true" className="size-3.5" />
                {ad.imageCount}
              </span>
            )}
          </div>
        </div>

        <span
          aria-hidden="true"
          className="border-ink/10 bg-surface/92 text-ink shadow-card pointer-events-none absolute bottom-3 left-3 hidden size-9 place-items-center rounded-full border opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:grid"
        >
          <ZoomIn className="size-4" />
        </span>

        <div className="absolute right-3 bottom-3 origin-bottom-right -rotate-2 transition-transform duration-300 ease-out group-hover:-translate-y-0.5 group-hover:rotate-0">
          <span className="rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex items-center gap-1.5 border-2 px-3 py-1.5 text-[17px] leading-none font-extrabold tabular-nums">
            <PriceIcon aria-hidden="true" className="size-4 shrink-0" />
            {formatPriceInCurrency(ad.price, locale, displayCurrency)}
          </span>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2.5 px-1 pt-3.5 pb-1">
        <div className="text-muted flex items-center justify-between gap-3 text-[12px] font-semibold">
          <span className="inline-flex min-w-0 items-center gap-1">
            {showCategory && categoryLabel ? (
              <>
                <CategoryIcon name={categoryIcon} className="size-3.5 shrink-0" />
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

        {ad.specs.length > 0 && (
          <p className="text-muted line-clamp-1 text-[13px] font-medium">{ad.specs.join(' · ')}</p>
        )}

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
