import {
  ArrowRight,
  BadgeEuro,
  Check,
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import { useId, useState } from 'react'

import type {
  AgentAdResult,
  AgentFilterOptionsResult,
  AgentListing,
  AgentPriceContextResult,
  AgentSearchResult,
  AgentSimilarResult,
} from '#/lib/agent/chat'
import { researchResult } from '#/lib/agent/shopping'
import { cn } from '#/lib/cn'
import type { DisplayCurrency } from '#/lib/currency'
import type { Locale } from '#/lib/domain'
import { formatPrice } from '#/lib/format'
import { formatNumber } from '#/lib/format'

import { AgentListingCard, AgentListingTile } from './AgentListingCard'

export const AGENT_TOOL_LABELS: Record<string, { mk: string; en: string }> = {
  ask_question: { mk: 'Подготвувам прашање', en: 'Preparing a question' },
  research_product: { mk: 'Проверувам извори за моделот', en: 'Checking model references' },
  search_ads: { mk: 'Барам огласи', en: 'Searching listings' },
  get_ad: { mk: 'Читам оглас', en: 'Reading listing' },
  get_filter_options: { mk: 'Проверувам филтри', en: 'Checking filters' },
  list_categories: { mk: 'Проверувам категории', en: 'Checking categories' },
  list_cities: { mk: 'Проверувам градови', en: 'Checking cities' },
  get_price_context: { mk: 'Споредувам цени', en: 'Checking comparable prices' },
  get_similar_ads: { mk: 'Барам слични огласи', en: 'Finding similar listings' },
  apply_search: { mk: 'Ги применувам филтрите', en: 'Updating search' },
  open_ad: { mk: 'Го отворам огласот', en: 'Opening listing' },
  toggle_saved_ad: { mk: 'Ја менувам зачуваната листа', en: 'Updating saved list' },
  compare_ads: { mk: 'Ја менувам споредбата', en: 'Updating comparison' },
}

const SUGGESTION_LABELS: Record<string, { mk: string; en: string }> = {
  'Increase the maximum price': {
    mk: 'Зголеми ја максималната цена',
    en: 'Increase the maximum price',
  },
  'Lower the minimum price': { mk: 'Намали ја минималната цена', en: 'Lower the minimum price' },
  'Remove the city filter': { mk: 'Отстрани го градот', en: 'Remove the city filter' },
  'Try a wider category': { mk: 'Пробај поширока категорија', en: 'Try a wider category' },
  'Remove one or more filters': {
    mk: 'Отстрани еден или повеќе филтри',
    en: 'Remove one or more filters',
  },
  'Try different keywords': { mk: 'Пробај други клучни зборови', en: 'Try different keywords' },
  'Try broader search criteria': {
    mk: 'Пробај пошироки критериуми',
    en: 'Try broader search criteria',
  },
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeLocalUrl(url: unknown, locale: Locale): string | null {
  if (typeof url !== 'string' || !url.startsWith(`/${locale}/`) || url.startsWith('//')) return null
  return url
}

export function isAgentSearchResult(value: unknown): value is AgentSearchResult {
  return isRecord(value) && Array.isArray(value.items) && typeof value.total === 'number'
}

export function isAgentListing(value: unknown): value is AgentListing {
  return isRecord(value) && typeof value.id === 'number' && typeof value.title === 'string'
}

export function isAgentAdResult(value: unknown): value is AgentAdResult {
  return isRecord(value) && isAgentListing(value.ad)
}

export function isAgentSimilarResult(value: unknown): value is AgentSimilarResult {
  return isRecord(value) && Array.isArray(value.items)
}

export function isAgentPriceContextResult(value: unknown): value is AgentPriceContextResult {
  return isRecord(value) && typeof value.adId === 'number'
}

export function isAgentFilterOptionsResult(value: unknown): value is AgentFilterOptionsResult {
  return isRecord(value) && typeof value.categoryId === 'number'
}

export function AgentToolStatus({
  toolName,
  state,
  locale,
}: {
  toolName: string
  state: string
  locale: Locale
}) {
  const label = AGENT_TOOL_LABELS[toolName]?.[locale]
  if (!label) return null
  return (
    <div className="border-ink/10 bg-canvas/70 text-ink/75 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold">
      {state === 'input-streaming' || state === 'input-available' ? (
        <LoaderCircle aria-hidden="true" className="text-cobalt size-3.5 shrink-0 animate-spin" />
      ) : (
        <Check aria-hidden="true" className="text-success size-3.5 shrink-0" />
      )}
      {label}…
    </div>
  )
}

function SearchResultsView({
  result,
  locale,
  displayCurrency,
}: {
  result: AgentSearchResult
  locale: Locale
  displayCurrency: DisplayCurrency
}) {
  const countLabel =
    locale === 'mk'
      ? `${formatNumber(result.total, locale)} ${result.total === 1 ? 'оглас' : 'огласи'}`
      : `${formatNumber(result.total, locale)} ${result.total === 1 ? 'listing' : 'listings'}`
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-ink text-xs font-extrabold tracking-[0.04em] uppercase">{countLabel}</p>
        {result.items.length > 0 && safeLocalUrl(result.url, locale) ? (
          <a
            href={safeLocalUrl(result.url, locale) ?? undefined}
            className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1 text-xs font-extrabold underline underline-offset-2"
          >
            {locale === 'mk' ? 'Види ги сите резултати' : 'See all results'}
            <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
          </a>
        ) : null}
      </div>
      {result.items.length === 0 ? (
        <div className="border-ink/15 bg-surface rounded-2xl border border-dashed p-4">
          <p className="text-ink text-sm font-bold">
            {locale === 'mk'
              ? 'Нема огласи за овие критериуми.'
              : 'No listings matched these criteria.'}
          </p>
          {result.suggestions && result.suggestions.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {result.suggestions.map((suggestion) => {
                const label = SUGGESTION_LABELS[suggestion]?.[locale] ?? suggestion
                return (
                  <li
                    key={suggestion}
                    className="border-ink/10 bg-surface text-ink/80 rounded-full border px-2.5 py-1 text-[11px] font-bold"
                  >
                    {label}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : (
        <ListingStrip items={result.items} locale={locale} displayCurrency={displayCurrency} />
      )}
    </div>
  )
}

/**
 * Raw tool results stay compact: a horizontal strip of tiles, expandable to
 * the full card list. The assistant's answer carries the highlighted picks.
 */
function ListingStrip({
  items,
  locale,
  displayCurrency,
}: {
  items: AgentListing[]
  locale: Locale
  displayCurrency: DisplayCurrency
}) {
  const [expanded, setExpanded] = useState(false)
  const mk = locale === 'mk'
  const listId = useId()
  return (
    <div className="space-y-2">
      {expanded ? (
        <div id={listId} className="grid gap-2.5">
          {items.map((item) => (
            <AgentListingCard
              key={item.id}
              item={item}
              locale={locale}
              displayCurrency={displayCurrency}
            />
          ))}
        </div>
      ) : (
        <ul
          id={listId}
          aria-label={mk ? 'Пронајдени огласи' : 'Listings found'}
          className="-mx-1 flex snap-x snap-mandatory [scrollbar-width:thin] gap-2 overflow-x-auto px-1 pb-1"
        >
          {items.map((item) => (
            <li key={item.id} className="flex">
              <AgentListingTile item={item} locale={locale} displayCurrency={displayCurrency} />
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded((value) => !value)}
        className="text-cobalt hover:text-cobalt-deep inline-flex min-h-8 items-center gap-1 text-xs font-extrabold underline-offset-2 hover:underline"
      >
        {expanded
          ? mk
            ? 'Прикажи компактно'
            : 'Show compact'
          : mk
            ? `Прикажи ги сите ${items.length} како листа`
            : `Show all ${items.length} as a list`}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
            expanded && 'rotate-180',
          )}
        />
      </button>
    </div>
  )
}

function ListingDescription({ text, locale }: { text: string; locale: Locale }) {
  const [expanded, setExpanded] = useState(false)
  const long = text.length > 280 || text.split('\n').length > 4
  return (
    <div className="bg-surface border-ink/10 rounded-2xl border p-3.5">
      <p
        className={cn(
          'text-ink/80 text-sm leading-relaxed whitespace-pre-line',
          long && !expanded && 'line-clamp-4',
        )}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="text-cobalt hover:text-cobalt-deep mt-1 min-h-8 text-xs font-extrabold hover:underline"
        >
          {expanded ? (locale === 'mk' ? 'Помалку' : 'Less') : locale === 'mk' ? 'Повеќе' : 'More'}
        </button>
      )}
    </div>
  )
}

export function AgentToolResult({
  toolName,
  output,
  locale,
  displayCurrency,
}: {
  toolName: string
  output: unknown
  locale: Locale
  displayCurrency: DisplayCurrency
}) {
  if (toolName === 'research_product') {
    const result = researchResult.safeParse(output)
    if (!result.success || !result.data.sources.length) return null
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
        <span className="text-muted wrap-anywhere">
          {locale === 'mk' ? 'Извори' : 'Sources'} · {result.data.product}
        </span>
        {[...new Set(result.data.sources.map((s) => s.url))].map((url, index) => (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="border-line bg-surface text-cobalt hover:border-cobalt inline-flex min-h-8 max-w-full items-center rounded-lg border px-2 wrap-anywhere hover:underline"
          >
            {index + 1}. {new URL(url).hostname.replace(/^www\./, '')}
          </a>
        ))}
      </div>
    )
  }
  if (toolName === 'search_ads' && isAgentSearchResult(output)) {
    return <SearchResultsView result={output} locale={locale} displayCurrency={displayCurrency} />
  }
  if (toolName === 'get_ad' && isAgentAdResult(output)) {
    return (
      <div className="space-y-2.5">
        <AgentListingCard item={output.ad} locale={locale} displayCurrency={displayCurrency} />
        {output.description && <ListingDescription text={output.description} locale={locale} />}
        {output.sellerName && (
          <p className="text-muted text-xs font-semibold">
            {locale === 'mk' ? `Продавач: ${output.sellerName}` : `Seller: ${output.sellerName}`}
          </p>
        )}
      </div>
    )
  }
  if (toolName === 'get_similar_ads' && isAgentSimilarResult(output)) {
    if (output.items.length === 0) return null
    return <ListingStrip items={output.items} locale={locale} displayCurrency={displayCurrency} />
  }
  if (toolName === 'get_price_context' && isAgentPriceContextResult(output)) {
    const context = output.context
    if (!context) {
      return (
        <p className="text-muted border-ink/10 bg-surface rounded-2xl border p-3.5 text-xs font-semibold">
          {locale === 'mk'
            ? 'Нема доволно споредливи цени за овој оглас.'
            : 'Not enough comparable prices for this listing.'}
        </p>
      )
    }
    const formatAmount = (amount: number) =>
      formatPrice(
        { kind: 'fixed', amount, currency: context.currency, previousAmount: null },
        locale,
      )
    const median = formatAmount(context.median)
    const typicalLow = formatAmount(context.typicalLow ?? context.min)
    const typicalHigh = formatAmount(context.typicalHigh ?? context.max)
    const unreliable = context.reliability !== 'ok'
    const positionLabel =
      context.position === 'below'
        ? locale === 'mk'
          ? 'под просекот'
          : 'below comparable'
        : context.position === 'above'
          ? locale === 'mk'
            ? 'над просекот'
            : 'above comparable'
          : locale === 'mk'
            ? 'околу просекот'
            : 'around comparable'
    const criteria = context.comparable?.criteria ?? []
    return (
      <div className="border-ink bg-skyblock/35 rounded-2xl border-2 p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold">
          <BadgeEuro aria-hidden="true" className="text-cobalt size-4 shrink-0" />
          {locale === 'mk' ? 'Ценовен контекст' : 'Price context'}
          {unreliable ? (
            <span className="border-danger/30 bg-peachblock text-danger inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold">
              <TriangleAlert aria-hidden="true" className="size-3 shrink-0" />
              {locale === 'mk' ? 'несигурна цена' : 'unreliable price'}
            </span>
          ) : (
            <span className="border-ink/15 bg-surface rounded-full border px-2 py-0.5 text-[11px] font-bold">
              {positionLabel}
            </span>
          )}
        </div>
        {unreliable && (
          <p className="text-danger mt-2 text-xs leading-relaxed font-bold">
            {locale === 'mk'
              ? 'Цената е означена како невообичаена за оваа категорија; не се прикажува како фер цена.'
              : 'This price is marked unusual for its category and is not shown as a fair-price position.'}
          </p>
        )}
        <p className="text-ink mt-2 text-sm font-semibold">
          {locale === 'mk'
            ? `Типично ${typicalLow} – ${typicalHigh} · медијана ${median} · примерок ${context.sampleSize}`
            : `Typical ${typicalLow} – ${typicalHigh} · median ${median} · sample ${context.sampleSize}`}
        </p>
        {criteria.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {criteria.map((criterion) => (
              <span
                key={criterion.key}
                className="border-ink/10 bg-surface text-ink/80 rounded-full border px-2 py-0.5 text-[10px] font-bold"
              >
                {locale === 'mk'
                  ? `${criterion.label}: ${criterion.value}`
                  : `${criterion.labelEn ?? criterion.label}: ${criterion.valueEn ?? criterion.value}`}
              </span>
            ))}
          </div>
        )}
        <p className="text-muted mt-1 text-xs leading-relaxed">
          {context.basis === 'model-regression'
            ? locale === 'mk'
              ? 'Проценка од модел врз слични огласи (година/километри/површина), не официјална валуација.'
              : 'Model estimate from comparable listings (year/mileage/area), not an official valuation.'
            : locale === 'mk'
              ? 'Проценка од слични огласи; проверете ги деталите и состојбата на предметот.'
              : 'Estimate from comparable listings; verify details and item condition.'}
        </p>
      </div>
    )
  }
  if (
    toolName === 'toggle_saved_ad' &&
    isRecord(output) &&
    output.status === 'manual_action_required'
  ) {
    const url = safeLocalUrl(output.url, locale)
    if (!url) return null
    return (
      <a
        href={url}
        className="border-ink bg-butter text-ink hover:bg-butter/80 inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-extrabold"
      >
        {locale === 'mk' ? 'Отвори оглас и зачувај рачно' : 'Open listing to save manually'}
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
      </a>
    )
  }
  if (toolName === 'toggle_saved_ad' && isRecord(output) && typeof output.saved === 'boolean') {
    const saved = output.saved
    return (
      <p className="text-ink/80 inline-flex items-center gap-1.5 text-xs font-bold">
        <Check aria-hidden="true" className="text-success size-3.5 shrink-0" />
        {saved
          ? locale === 'mk'
            ? 'Зачувано во локалната листа'
            : 'Saved to your list'
          : locale === 'mk'
            ? 'Отстрането од зачувани'
            : 'Removed from saved'}
      </p>
    )
  }
  if (toolName === 'compare_ads' && isRecord(output) && Array.isArray(output.adIds)) {
    const url = safeLocalUrl(output.url, locale)
    if (!url) return null
    return (
      <a
        href={url}
        className="border-ink bg-butter text-ink hover:bg-butter/80 inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-extrabold"
      >
        {locale === 'mk' ? 'Отвори споредба' : 'Open comparison'}
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
      </a>
    )
  }
  if ((toolName === 'apply_search' || toolName === 'open_ad') && isRecord(output)) {
    const url = safeLocalUrl(output.url, locale)
    if (!url) return null
    return (
      <a
        href={url}
        className="text-cobalt hover:text-cobalt-deep inline-flex items-center gap-1 text-xs font-extrabold underline underline-offset-2"
      >
        {locale === 'mk' ? 'Отвори во апликацијата' : 'Open in the app'}
        <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
      </a>
    )
  }
  if (toolName === 'get_filter_options' && isAgentFilterOptionsResult(output)) {
    return (
      <p className="text-muted inline-flex items-center gap-1.5 text-xs font-semibold">
        <Check aria-hidden="true" className="text-success size-3.5 shrink-0" />
        {locale === 'mk'
          ? `Проверени филтри за ${output.categoryLabel}`
          : `Checked filters for ${output.categoryLabel}`}
      </p>
    )
  }
  return null
}

export function AgentToolError({ locale }: { locale: Locale }) {
  return (
    <p
      role="alert"
      className="text-danger border-danger/30 bg-peachblock/50 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold"
    >
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      {locale === 'mk'
        ? 'Оваа проверка не успеа. Пробај повторно.'
        : 'That check failed. Try again.'}
    </p>
  )
}
