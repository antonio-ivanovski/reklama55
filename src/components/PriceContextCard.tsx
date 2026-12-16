import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ChartNoAxesColumnIncreasing,
  Info,
  Minus,
  Search,
  Tag,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { formatPriceInCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { formatNumber } from '#/lib/format'
import { t } from '#/lib/i18n'
import type { AdPriceContext, PricePosition } from '#/lib/price-context'
import { findPriceGuideForComparable, priceGuidePath } from '#/lib/price-guides'
import { FILTER_KEY_PATTERN, type SearchUrlState } from '#/lib/search-params'
import { useLocalDisplayCurrency } from '#/lib/use-local-store'
import { getPriceContextData } from '#/server/price-context.functions'

interface PriceContextCardProps {
  adId: number
  locale: Locale
}

interface PriceContextStrings {
  basedOn: (count: string) => string
  typicalLow: string
  median: string
  typicalHigh: string
  thisPrice: string
  position: Record<PricePosition, string>
  caveat: string
  modelCaveat: string
  seeSimilar: string
  seePriceGuide: string
  deferredHint: string
  showEstimate: string
}

const STRINGS: Record<Locale, PriceContextStrings> = {
  mk: {
    basedOn: (count) => `Врз основа на ${count} слични огласи`,
    typicalLow: 'Типично ниско',
    median: 'Медијана',
    typicalHigh: 'Типично високо',
    thisPrice: 'Оваа цена',
    position: {
      below: 'Под медијаната',
      around: 'Околу медијаната',
      above: 'Над медијаната',
    },
    caveat: 'Проценка од слични активни огласи. Не е официјална проценка на вредноста.',
    modelCaveat:
      'Проценка од модел на слични огласи според година, километри или површина. Не е официјална проценка на вредноста.',
    seeSimilar: 'Види слични огласи',
    seePriceGuide: 'Види цени по години',
    deferredHint: 'Проценката се вчитува кога ќе дојдеш до овој дел.',
    showEstimate: 'Прикажи проценка',
  },
  en: {
    basedOn: (count) => `Based on ${count} similar listings`,
    typicalLow: 'Typical low',
    median: 'Median',
    typicalHigh: 'Typical high',
    thisPrice: 'This price',
    position: {
      below: 'Below median',
      around: 'Around median',
      above: 'Above median',
    },
    caveat: 'Estimate from comparable active listings. Not an official valuation.',
    modelCaveat:
      'Model estimate from comparable listings by year, mileage or area. Not an official valuation.',
    seeSimilar: 'See similar listings',
    seePriceGuide: 'See prices by year',
    deferredHint: 'The estimate loads when this section comes into view.',
    showEstimate: 'Show estimate',
  },
}

const CHIP_CLASS =
  'border-ink/10 bg-canvas text-ink/85 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold'

function isFilterKey(key: string): key is `f${string}` {
  return FILTER_KEY_PATTERN.test(key)
}

const POSITION_BADGE_CLASS: Record<PricePosition, string> = {
  below: 'border-success/30 bg-mintblock text-ink',
  around: 'border-ink/15 bg-butter/80 text-ink',
  above: 'border-ink/15 bg-peachblock text-ink',
}

function formatContextPrice(value: number, locale: Locale, displayCurrency: 'EUR' | 'MKD'): string {
  return formatPriceInCurrency(
    { kind: 'fixed', amount: value, currency: 'EUR', previousAmount: null },
    locale,
    displayCurrency,
  )
}

/**
 * SSR-safe one-shot visibility observer. Starts hidden on both server and
 * hydration so deferred placeholders match, then enables once near the
 * viewport (or immediately when IntersectionObserver is unavailable).
 */
function useNearViewportOnce<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    if (near) return undefined
    const node = ref.current
    if (!node) return undefined
    if (typeof IntersectionObserver === 'undefined') {
      const timer = setTimeout(() => {
        setNear(true)
      }, 0)
      return () => clearTimeout(timer)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setNear(true)
            observer.disconnect()
            break
          }
        }
      },
      { rootMargin: '300px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [near])

  return { ref, near }
}

export function PriceContextCardContent({
  context,
  locale,
}: {
  context: AdPriceContext | null
  locale: Locale
}) {
  const headingId = useId()
  const displayCurrency = useLocalDisplayCurrency()
  const strings = STRINGS[locale]
  if (!context || context.reliability !== 'ok') return null

  const comparable = context.comparable
  const PositionIcon =
    context.position === 'below' ? TrendingDown : context.position === 'above' ? TrendingUp : Minus
  const positionIconClass =
    context.position === 'below'
      ? 'text-success'
      : context.position === 'around'
        ? 'text-ink/70'
        : 'text-ink'
  const tiles = [
    { label: strings.typicalLow, value: context.typicalLow },
    { label: strings.median, value: context.median },
    { label: strings.typicalHigh, value: context.typicalHigh },
  ] as const

  const similarSearch: SearchUrlState = { cat: context.categoryId }
  for (const [key, value] of Object.entries(comparable.filters)) {
    if (isFilterKey(key)) similarSearch[key] = value
  }
  if (comparable.cityId) similarSearch.city = comparable.cityId
  const priceGuide = findPriceGuideForComparable(comparable)

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border-ink/10 bg-surface shadow-card border p-5"
    >
      <h2
        id={headingId}
        className="font-display flex items-center gap-2.5 text-base font-extrabold tracking-[-0.03em]"
      >
        <span className="border-ink/10 bg-skyblock grid size-8 shrink-0 place-items-center rounded-xl border">
          <ChartNoAxesColumnIncreasing aria-hidden="true" className="text-ink size-4" />
        </span>
        {t(locale, 'ad.priceContext')}
      </h2>

      <p className="text-muted mt-2 text-xs font-semibold">
        {strings.basedOn(formatNumber(context.sampleSize, locale))}
      </p>

      {comparable.criteria.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {comparable.criteria.map((criterion) => (
            <span key={criterion.key} className={CHIP_CLASS}>
              <Tag aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
              <span className="max-w-[190px] truncate">
                {locale === 'en'
                  ? `${criterion.labelEn ?? criterion.label}: ${criterion.valueEn ?? criterion.value}`
                  : `${criterion.label}: ${criterion.value}`}
              </span>
            </span>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-extrabold ${POSITION_BADGE_CLASS[context.position]}`}
        >
          <PositionIcon aria-hidden="true" className={`size-3.5 shrink-0 ${positionIconClass}`} />
          {strings.position[context.position]}
        </span>
        <span className="text-muted text-[11px] font-bold">
          {strings.thisPrice}:{' '}
          <span className="text-ink tabular-nums">
            {formatContextPrice(context.adPrice, locale, displayCurrency)}
          </span>
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="border-ink/10 bg-canvas/70 min-w-0 rounded-xl border px-2.5 py-2"
          >
            <dt className="text-muted text-[10px] font-extrabold tracking-[0.1em] uppercase">
              {tile.label}
            </dt>
            <dd className="font-display text-ink mt-1 text-[13px] leading-tight font-extrabold tracking-[-0.02em] whitespace-nowrap tabular-nums">
              {formatContextPrice(tile.value, locale, displayCurrency)}
            </dd>
          </div>
        ))}
      </dl>

      <p className="text-muted mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed font-semibold">
        <Info aria-hidden="true" className="text-cobalt mt-0.5 size-3.5 shrink-0" />
        {context.basis === 'model-regression' ? strings.modelCaveat : strings.caveat}
      </p>

      <Link
        to="/$locale/search"
        params={{ locale }}
        search={similarSearch}
        className="border-line bg-surface text-ink hover:border-ink mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        {strings.seeSimilar}
      </Link>

      {priceGuide && (
        <a
          href={priceGuidePath(locale, priceGuide.slug)}
          className="border-line bg-surface text-ink hover:border-ink mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors"
        >
          <ChartNoAxesColumnIncreasing aria-hidden="true" className="size-4 shrink-0" />
          {strings.seePriceGuide}
        </a>
      )}
    </section>
  )
}

export function PriceContextCard({ adId, locale }: PriceContextCardProps) {
  const headingId = useId()
  const { ref: sectionRef, near } = useNearViewportOnce<HTMLElement>()
  const [requested, setRequested] = useState(false)
  const active = near || requested
  const strings = STRINGS[locale]
  const query = useQuery({
    queryKey: ['price-context', adId] as const,
    queryFn: () => getPriceContextData({ data: { id: adId } }),
    enabled: active,
    staleTime: 10 * 60_000,
    retry: 0,
  })

  const heading = (
    <h2
      id={headingId}
      className="font-display flex items-center gap-2.5 text-base font-extrabold tracking-[-0.03em]"
    >
      <span className="border-ink/10 bg-skyblock grid size-8 shrink-0 place-items-center rounded-xl border">
        <ChartNoAxesColumnIncreasing aria-hidden="true" className="text-ink size-4" />
      </span>
      {t(locale, 'ad.priceContext')}
    </h2>
  )

  if (!active) {
    return (
      <section
        ref={sectionRef}
        aria-labelledby={headingId}
        className="rounded-card border-ink/10 bg-surface shadow-card border p-5"
      >
        {heading}
        <div className="text-muted mt-3 flex min-h-[17rem] flex-col items-center justify-center gap-2.5 text-center">
          <span
            aria-hidden="true"
            className="border-ink/10 bg-canvas text-muted grid size-10 place-items-center rounded-xl border"
          >
            <ChartNoAxesColumnIncreasing className="size-5" />
          </span>
          <p className="max-w-[15rem] text-xs leading-relaxed font-semibold">
            {strings.deferredHint}
          </p>
          <button
            type="button"
            onClick={() => {
              setRequested(true)
            }}
            className="border-line bg-surface text-ink hover:border-ink mt-1 inline-flex h-9 items-center justify-center rounded-full border px-3.5 text-xs font-bold transition-colors"
          >
            {strings.showEstimate}
          </button>
        </div>
      </section>
    )
  }

  if (query.isPending && !query.isError) {
    return (
      <section
        aria-busy="true"
        aria-labelledby={headingId}
        className="rounded-card border-ink/10 bg-surface shadow-card border p-5"
      >
        {heading}
        <output aria-live="polite" className="mt-3 block min-h-[17rem]">
          <p className="text-muted flex items-center gap-2 text-xs font-semibold">
            <span
              aria-hidden="true"
              className="border-line border-t-cobalt size-3.5 shrink-0 animate-spin rounded-full border-2"
            />
            {t(locale, 'ad.priceContext.loading')}
          </p>
          <span aria-hidden="true" className="mt-3 grid grid-cols-3 gap-2">
            <span className="bg-canvas block h-12 animate-pulse rounded-xl" />
            <span className="bg-canvas block h-12 animate-pulse rounded-xl" />
            <span className="bg-canvas block h-12 animate-pulse rounded-xl" />
          </span>
        </output>
      </section>
    )
  }

  const context = query.data?.context
  if (query.isError || !context) return null
  return <PriceContextCardContent context={context} locale={locale} />
}
