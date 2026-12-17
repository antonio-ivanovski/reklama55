import { Link } from '@tanstack/react-router'
import { ArrowUpRight, ImageOff, MapPin } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { CompareButton, SaveButton } from '#/components/AdActions'
import type { AgentListing } from '#/lib/agent/chat'
import { formatPriceInCurrency, type DisplayCurrency } from '#/lib/currency'
import type { AdSummary, Locale } from '#/lib/domain'

export function agentListingToSummary(item: AgentListing): AdSummary {
  return {
    id: item.id,
    title: item.title,
    price: item.price,
    imageUrl: item.imageUrl,
    imageCount: item.imageUrl ? 1 : 0,
    images: item.imageUrl ? [{ small: item.imageUrl, big: item.imageUrl }] : [],
    cityId: null,
    cityName: item.location || null,
    categoryId: null,
    categoryName: item.category || null,
    publishedAt: null,
    dateLabel: null,
    specs: item.specs,
    badges: {
      promoted: false,
      highlighted: false,
      company: false,
      isNew: false,
      urgent: false,
    },
  }
}

export function AgentListingCard({
  item,
  locale,
  displayCurrency,
  note,
}: {
  item: AgentListing
  locale: Locale
  displayCurrency: DisplayCurrency
  /** Assistant reasoning shown with the listing (rendered inline markdown). */
  note?: ReactNode
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const summary = agentListingToSummary(item)
  const priceText = formatPriceInCurrency(item.price, locale, displayCurrency)
  const showImage = Boolean(item.imageUrl) && !imageFailed
  return (
    <article className="border-ink/10 bg-surface flex min-w-0 gap-3 rounded-2xl border p-3 sm:gap-4 sm:p-4">
      <div className="border-ink/10 bg-canvas relative grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl border sm:size-24">
        {showImage && item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt=""
            width={96}
            height={96}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <ImageOff aria-hidden="true" className="text-muted size-6" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(item.id) }}
            className="text-ink hover:text-cobalt line-clamp-2 min-w-0 text-sm leading-snug font-extrabold tracking-[-0.01em] sm:text-[15px]"
          >
            {item.title}
          </Link>
          <span className="text-ink shrink-0 text-sm font-extrabold tabular-nums sm:text-base">
            {priceText}
          </span>
        </div>
        {note ? (
          <div className="text-ink/85 text-[13px] leading-snug sm:text-sm">{note}</div>
        ) : null}
        <div className="text-muted flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
          {item.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
              {item.location}
            </span>
          )}
          {item.category && <span className="truncate">{item.category}</span>}
        </div>
        {item.specs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {item.specs.map((spec) => (
              <span
                key={spec}
                className="border-ink/10 bg-canvas text-ink/80 max-w-full truncate rounded-full border px-2 py-0.5 text-[11px] font-bold"
              >
                {spec}
              </span>
            ))}
          </div>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Link
            to="/$locale/ad/$adId"
            params={{ locale, adId: String(item.id) }}
            className="border-ink bg-ink text-surface hover:bg-cobalt hover:border-cobalt inline-flex h-9 items-center gap-1.5 rounded-full border-2 px-3 text-xs font-extrabold transition-colors"
          >
            {locale === 'mk' ? 'Види оглас' : 'Open listing'}
            <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
          </Link>
          <SaveButton ad={summary} locale={locale} variant="row" />
          <CompareButton ad={summary} locale={locale} variant="row" />
        </div>
      </div>
    </article>
  )
}

/** Compact vertical tile for the horizontal search-results strip. */
export function AgentListingTile({
  item,
  locale,
  displayCurrency,
}: {
  item: AgentListing
  locale: Locale
  displayCurrency: DisplayCurrency
}) {
  const [imageFailed, setImageFailed] = useState(false)
  const showImage = Boolean(item.imageUrl) && !imageFailed
  return (
    <Link
      to="/$locale/ad/$adId"
      params={{ locale, adId: String(item.id) }}
      className="group border-ink/10 bg-surface hover:border-ink flex w-36 shrink-0 snap-start flex-col overflow-hidden rounded-xl border transition-colors sm:w-40"
    >
      <span className="bg-canvas relative grid aspect-[4/3] w-full place-items-center overflow-hidden">
        {showImage && item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt=""
            width={160}
            height={120}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className="size-full object-cover"
          />
        ) : (
          <ImageOff aria-hidden="true" className="text-muted size-5" />
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 p-2">
        <span className="text-ink text-[13px] font-extrabold tabular-nums">
          {formatPriceInCurrency(item.price, locale, displayCurrency)}
        </span>
        <span className="text-ink/85 group-hover:text-cobalt line-clamp-2 text-xs leading-snug font-bold">
          {item.title}
        </span>
      </span>
    </Link>
  )
}

/** Inline listing mention inside assistant prose. */
export function AgentListingChip({
  item,
  locale,
  displayCurrency,
}: {
  item: AgentListing
  locale: Locale
  displayCurrency: DisplayCurrency
}) {
  return (
    <Link
      to="/$locale/ad/$adId"
      params={{ locale, adId: String(item.id) }}
      title={item.title}
      className="border-ink/15 bg-surface hover:border-ink mx-0.5 inline-flex max-w-full items-center gap-1.5 rounded-full border py-0.5 pr-2 pl-0.5 align-middle text-[13px] leading-5 font-bold no-underline transition-colors"
    >
      {item.imageUrl ? (
        <img
          src={item.imageUrl}
          alt=""
          width={20}
          height={20}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="size-5 shrink-0 rounded-full object-cover"
        />
      ) : null}
      <span className="text-ink min-w-0 truncate sm:max-w-[16rem]">{item.title}</span>
      <span className="text-muted shrink-0 tabular-nums">
        {formatPriceInCurrency(item.price, locale, displayCurrency)}
      </span>
    </Link>
  )
}
