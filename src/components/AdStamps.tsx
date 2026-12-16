import { Building2, HandCoins, Sparkles, TrendingDown, Zap } from 'lucide-react'

import { cn } from '#/lib/cn'
import { displayPriceParts, type DisplayCurrency } from '#/lib/currency'
import type { AdBadges, Locale, Price } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { discountPercent } from '#/lib/listing-facts'

/**
 * Signature rotated market price tag. `photo` is the tilted sticker pinned to
 * grid photos; `rail` is the straight, consistent price block in row rails.
 */
export function AdPriceTag({
  price,
  locale,
  displayCurrency,
  variant = 'photo',
  className,
}: {
  price: Price
  locale: Locale
  displayCurrency: DisplayCurrency
  variant?: 'photo' | 'rail'
  className?: string
}) {
  const negotiable = price.kind === 'negotiable'
  const { text, suffix, currency } = displayPriceParts(price, locale, displayCurrency)
  const length = text.length + suffix.length
  return (
    <span
      className={cn(
        'rounded-tag border-ink text-ink shadow-tag inline-flex w-fit max-w-full items-center gap-1.5 border-2 text-center leading-tight font-extrabold tabular-nums',
        currency === 'MKD' ? 'bg-mintblock' : 'bg-butter',
        variant === 'photo'
          ? 'origin-left -rotate-2 px-3 py-1.5 text-[17px]'
          : 'rotate-0 px-3 py-2 text-[19px]',
        variant === 'rail' && length >= 12 && 'px-2 text-base',
        variant === 'rail' && length >= 15 && 'px-1.5 text-sm',
        negotiable && 'border-dashed',
        className,
      )}
    >
      {negotiable && <HandCoins aria-hidden="true" className="size-4 shrink-0" />}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {text}
        {suffix && <span className="text-[0.8em]">{suffix}</span>}
      </span>
    </span>
  )
}

/** Rotated stamp shown on top of listing photos for promoted placements. */
export function AdPromoStamp({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <span
      className={cn(
        'border-ink bg-surface/95 text-ink shadow-card pointer-events-none inline-flex -rotate-2 items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[10.5px] font-extrabold tracking-wide uppercase',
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
  className,
}: {
  price: Price
  locale: Locale
  className?: string
}) {
  const percent = discountPercent(price)
  if (percent === null || percent <= 0) return null
  return (
    <span
      title={locale === 'mk' ? 'Намалена цена' : 'Price drop'}
      className={cn(
        'text-success border-line bg-surface inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-extrabold tabular-nums',
        className,
      )}
    >
      <TrendingDown aria-hidden="true" className="size-3 shrink-0" />
      {locale === 'mk' ? `Намалена −${percent}%` : `Drop −${percent}%`}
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
        <span className="border-ink/30 bg-mintblock/80 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-extrabold">
          <Sparkles aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.new')}
        </span>
      )}
      {badges.urgent && (
        <span className="border-signal/40 bg-signal/10 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-extrabold">
          <Zap aria-hidden="true" className="text-signal size-3 shrink-0" />
          {t(locale, 'ad.urgent')}
        </span>
      )}
    </span>
  )
}
