import { Building2, HandCoins, Sparkles, TrendingDown, Zap } from 'lucide-react'

import { cn } from '#/lib/cn'
import { displayPriceParts, type DisplayCurrency } from '#/lib/currency'
import type { AdBadges, Locale, Price } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { discountPercent } from '#/lib/listing-facts'

/**
 * Plain bold tabular price in the listing ink colour. The default `rail`
 * variant is the in-flow listing price shown outside photos on rows and grid
 * cards; `photo` keeps a quiet surface backing for compact previews that still
 * overlay a photo.
 */
export function AdPriceTag({
  price,
  locale,
  displayCurrency,
  variant = 'rail',
  className,
}: {
  price: Price
  locale: Locale
  displayCurrency: DisplayCurrency
  variant?: 'photo' | 'rail'
  className?: string
}) {
  const negotiable = price.kind === 'negotiable'
  const { text, suffix } = displayPriceParts(price, locale, displayCurrency)
  return (
    <span
      className={cn(
        'text-ink inline-flex w-fit max-w-full items-center leading-tight font-extrabold tabular-nums',
        variant === 'photo'
          ? 'border-line bg-surface/95 shadow-card gap-1 rounded-lg border px-2 py-1 text-[14px]'
          : 'gap-1.5 text-[22px]',
        className,
      )}
    >
      {negotiable && (
        <HandCoins
          aria-hidden="true"
          className={cn('text-muted shrink-0', variant === 'photo' ? 'size-3.5' : 'size-4')}
        />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {text}
        {suffix && <span className="text-[0.68em] font-bold">{suffix}</span>}
      </span>
    </span>
  )
}

/** Compact promoted label shown on listing photos, kept flat and calm. */
export function AdPromoStamp({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <span
      className={cn(
        'border-line bg-surface/95 text-ink shadow-card pointer-events-none inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] leading-tight font-bold',
        className,
      )}
    >
      <Sparkles aria-hidden="true" className="text-signal size-3 shrink-0" />
      {t(locale, 'ad.promoted')}
    </span>
  )
}

/** Computed whole-percent discount cue shown next to the price/previous price. */
export function AdDiscountBadge({
  price,
  locale,
  compact = false,
  className,
}: {
  price: Price
  locale: Locale
  compact?: boolean
  className?: string
}) {
  const percent = discountPercent(price)
  if (percent === null || percent <= 0) return null
  const mk = locale === 'mk'
  return (
    <span
      title={mk ? 'Намалена цена' : 'Price drop'}
      className={cn(
        'text-success inline-flex items-center gap-1 text-[11.5px] leading-tight font-extrabold tabular-nums',
        className,
      )}
    >
      <TrendingDown aria-hidden="true" className="size-3 shrink-0" />
      {compact ? (
        <>
          <span className="sr-only">{mk ? 'Намалена ' : 'Drop '}</span>−{percent}%
        </>
      ) : mk ? (
        `Намалена −${percent}%`
      ) : (
        `Drop −${percent}%`
      )}
    </span>
  )
}

/**
 * Quiet status cues for high-value listing states. Recency is already carried
 * by the age label, and discount lives with the price, so only fresh, urgent
 * and company listings surface here.
 */
export function AdStatusStamps({
  badges,
  locale,
  className,
}: {
  badges: AdBadges
  locale: Locale
  className?: string
}) {
  if (!badges.company && !badges.isNew && !badges.urgent) return null
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      {badges.company && (
        <span className="text-muted inline-flex items-center gap-1 text-[11.5px] font-semibold">
          <Building2 aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.company')}
        </span>
      )}
      {badges.isNew && (
        <span className="border-line bg-mintblock/70 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-bold">
          <Sparkles aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.new')}
        </span>
      )}
      {badges.urgent && (
        <span className="border-line bg-peachblock/70 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-bold">
          <Zap aria-hidden="true" className="text-signal size-3 shrink-0" />
          {t(locale, 'ad.urgent')}
        </span>
      )}
    </span>
  )
}
