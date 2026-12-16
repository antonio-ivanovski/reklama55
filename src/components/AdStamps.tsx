import { Banknote, Building2, Clock, HandCoins, Sparkles, TrendingDown, Zap } from 'lucide-react'

import { cn } from '#/lib/cn'
import { formatPriceInCurrency, type DisplayCurrency } from '#/lib/currency'
import type { AdBadges, Locale, Price } from '#/lib/domain'
import { t } from '#/lib/i18n'
import { discountPercent } from '#/lib/listing-facts'

/** The signature rotated market price tag, with a distinct negotiable edge. */
export function AdPriceTag({
  price,
  locale,
  displayCurrency,
  className,
}: {
  price: Price
  locale: Locale
  displayCurrency: DisplayCurrency
  className?: string
}) {
  const negotiable = price.kind === 'negotiable'
  const Icon = negotiable ? HandCoins : Banknote
  return (
    <span
      className={cn(
        'rounded-tag border-ink bg-butter text-ink shadow-tag inline-flex w-fit origin-left -rotate-2 items-center gap-1.5 border-2 px-3 py-1.5 text-[18px] leading-none font-extrabold tabular-nums',
        negotiable && 'border-dashed',
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {formatPriceInCurrency(price, locale, displayCurrency)}
    </span>
  )
}

/** Rotated butter stamp shown on top of listing photos. */
export function AdPromoStamp({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <span
      className={cn(
        'border-ink bg-butter text-ink shadow-tag pointer-events-none inline-flex -rotate-2 items-center gap-1 rounded-full border-2 px-2.5 py-1 text-[11px] font-extrabold tracking-wide uppercase',
        className,
      )}
    >
      <Sparkles aria-hidden="true" className="size-3 shrink-0" />
      {t(locale, 'ad.promoted')}
    </span>
  )
}

/**
 * Lifecycle/market stamps as distinct sticker silhouettes rather than four
 * identical pills: outlined company stamp, mint fresh stamp, signal urgent
 * burst and a computed discount stamp.
 */
export function AdStatusStamps({
  badges,
  price,
  locale,
  postedToday,
  hasDiscount: hasDiscountOverride,
  className,
}: {
  badges: AdBadges
  price: Price
  locale: Locale
  postedToday?: boolean
  hasDiscount?: boolean
  className?: string
}) {
  const mk = locale === 'mk'
  const percent = discountPercent(price)
  const hasDiscount =
    (hasDiscountOverride ?? (price.previousAmount !== null && price.amount !== null)) &&
    percent !== null &&
    percent > 0
  const today = postedToday ?? false
  if (!badges.company && !badges.isNew && !today && !badges.urgent && !hasDiscount) return null
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      {badges.company && (
        <span className="border-ink/25 bg-surface text-ink inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] leading-tight font-extrabold">
          <Building2 aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.company')}
        </span>
      )}
      {badges.isNew && (
        <span className="border-ink bg-mintblock text-ink shadow-tag inline-flex rotate-1 items-center gap-1 rounded-full border-2 px-2 py-0.5 text-[11px] leading-tight font-extrabold">
          <Sparkles aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.new')}
        </span>
      )}
      {today && (
        <span className="border-ink/15 bg-mintblock/70 text-ink inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-bold">
          <Clock aria-hidden="true" className="size-3 shrink-0" />
          {mk ? 'Ново денес' : 'New today'}
        </span>
      )}
      {badges.urgent && (
        <span className="border-ink bg-signal text-ink shadow-tag inline-flex -rotate-1 items-center gap-1 rounded-md border-2 px-2 py-0.5 text-[11px] leading-tight font-extrabold tracking-wide uppercase">
          <Zap aria-hidden="true" className="size-3 shrink-0" />
          {t(locale, 'ad.urgent')}
        </span>
      )}
      {hasDiscount && percent !== null && percent > 0 && (
        <span
          title={mk ? 'Намалена цена' : 'Price drop'}
          className="bg-surface text-success border-ink/15 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-tight font-extrabold tabular-nums"
        >
          <TrendingDown aria-hidden="true" className="size-3 shrink-0" />
          {mk ? 'Намалена' : 'Drop'} −{percent}%
        </span>
      )}
    </span>
  )
}
