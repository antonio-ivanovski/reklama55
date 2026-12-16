import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  CalendarDays,
  Car,
  CarFront,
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
import type { ComparableLevel, PricePosition } from '#/lib/price-context'
import { useLocalDisplayCurrency } from '#/lib/use-local-store'
import { getPriceContextData } from '#/server/price-context.functions'

interface PriceContextCardProps {
  adId: number
  locale: Locale
}

interface PriceContextStrings {
  basedOn: (count: string) => string
  level: Record<ComparableLevel, string>
  category: string
  brand: string
  model: string
  year: string
  low: string
  median: string
  high: string
  thisPrice: string
  position: Record<PricePosition, string>
  caveat: string
  seeSimilar: string
  deferredHint: string
  showEstimate: string
}

const STRINGS: Record<Locale, PriceContextStrings> = {
  mk: {
    basedOn: (count) => `Врз основа на ${count} слични огласи`,
    level: {
      model: 'по марка и модел',
      brand: 'по марка',
      category: 'по категорија',
    },
    category: 'Категорија',
    brand: 'Марка',
    model: 'Модел',
    year: 'Година',
    low: 'Најниска',
    median: 'Медијана',
    high: 'Највисока',
    thisPrice: 'Оваа цена',
    position: {
      below: 'Под медијаната',
      around: 'Околу медијаната',
      above: 'Над медијаната',
    },
    caveat: 'Проценка од слични активни огласи. Не е официјална проценка на вредноста.',
    seeSimilar: 'Види слични огласи',
    deferredHint: 'Проценката се вчитува кога ќе дојдеш до овој дел.',
    showEstimate: 'Прикажи проценка',
  },
  en: {
    basedOn: (count) => `Based on ${count} similar listings`,
    level: {
      model: 'by brand and model',
      brand: 'by brand',
      category: 'by category',
    },
    category: 'Category',
    brand: 'Brand',
    model: 'Model',
    year: 'Year',
    low: 'Low',
    median: 'Median',
    high: 'High',
    thisPrice: 'This price',
    position: {
      below: 'Below median',
      around: 'Around median',
      above: 'Above median',
    },
    caveat: 'Estimate from comparable active listings. Not an official valuation.',
    seeSimilar: 'See similar listings',
    deferredHint: 'The estimate loads when this section comes into view.',
    showEstimate: 'Show estimate',
  },
}

const CHIP_CLASS =
  'border-ink/10 bg-canvas text-ink/85 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold'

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

export function PriceContextCard({ adId, locale }: PriceContextCardProps) {
  const headingId = useId()
  const displayCurrency = useLocalDisplayCurrency()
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
    { label: strings.low, value: context.min },
    { label: strings.median, value: context.median },
    { label: strings.high, value: context.max },
  ] as const

  const similarQuery =
    comparable.level === 'model'
      ? [comparable.brand, comparable.model].filter(Boolean).join(' ')
      : comparable.level === 'brand'
        ? (comparable.brand ?? '')
        : ''
  const search: { cat: number; q?: string } = { cat: context.categoryId }
  if (similarQuery) search.q = similarQuery

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-card border-ink/10 bg-surface shadow-card border p-5"
    >
      {heading}

      <p className="text-muted mt-2 text-xs font-semibold">
        {strings.basedOn(formatNumber(context.sampleSize, locale))} ·{' '}
        {strings.level[comparable.level]}
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {comparable.category && (
          <span className={CHIP_CLASS}>
            <Tag aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
            <span className="sr-only">{strings.category}: </span>
            <span className="max-w-[180px] truncate">{comparable.category}</span>
          </span>
        )}
        {comparable.brand && (
          <span className={CHIP_CLASS}>
            <CarFront aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
            <span className="sr-only">{strings.brand}: </span>
            <span>{comparable.brand}</span>
          </span>
        )}
        {comparable.model && (
          <span className={CHIP_CLASS}>
            <Car aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
            <span className="sr-only">{strings.model}: </span>
            <span>{comparable.model}</span>
          </span>
        )}
        {comparable.year != null && (
          <span className={CHIP_CLASS}>
            <CalendarDays aria-hidden="true" className="text-cobalt size-3.5 shrink-0" />
            <span className="sr-only">{strings.year}: </span>
            <span className="tabular-nums">{comparable.year}</span>
          </span>
        )}
      </div>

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
        {strings.caveat}
      </p>

      <Link
        to="/$locale/search"
        params={{ locale }}
        search={search}
        className="border-line bg-surface text-ink hover:border-ink mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        {strings.seeSimilar}
      </Link>
    </section>
  )
}
