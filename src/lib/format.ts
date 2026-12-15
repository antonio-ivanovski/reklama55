import type { CurrencyCode, Locale, Price, SearchSort } from './domain'

const LOCALE_TAGS: Record<Locale, string> = {
  mk: 'mk-MK',
  en: 'en-GB',
}

const NUMBER_LOCALES: Record<Locale, string> = {
  mk: 'mk-MK',
  en: 'en-GB',
}

const CURRENCY_SUFFIX: Record<CurrencyCode, string> = {
  EUR: '€',
  MKD: 'ден',
  USD: '$',
  UNKNOWN: '',
}

export function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(NUMBER_LOCALES[locale], { maximumFractionDigits: 0 }).format(value)
}

export function formatPrice(price: Price, locale: Locale): string {
  if (price.kind === 'negotiable') return locale === 'mk' ? 'По договор' : 'Negotiable'
  if (price.kind === 'unknown' || price.amount === null) {
    return locale === 'mk' ? 'Цена по барање' : 'Price on request'
  }
  const amount = formatNumber(price.amount, locale)
  const suffix = CURRENCY_SUFFIX[price.currency]
  if (!suffix) return amount
  if (price.currency === 'EUR')
    return locale === 'mk' ? `${amount} ${suffix}` : `${suffix}${amount}`
  if (price.currency === 'USD') return `${suffix}${amount}`
  return `${amount} ${suffix}`
}

export function formatDate(iso: string | null, locale: Locale): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function formatDateTime(iso: string | null, locale: Locale): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function formatAdAge(
  summary: { dateLabel: string | null; publishedAt: string | null },
  locale: Locale,
): string {
  if (summary.dateLabel) return summary.dateLabel
  if (!summary.publishedAt) return ''
  const date = new Date(summary.publishedAt)
  if (Number.isNaN(date.getTime())) return ''
  const now = Date.now()
  const diffDays = Math.floor((now - date.getTime()) / 86_400_000)
  if (diffDays <= 0) return locale === 'mk' ? 'Денес' : 'Today'
  if (diffDays === 1) return locale === 'mk' ? 'Вчера' : 'Yesterday'
  return formatDate(summary.publishedAt, locale)
}

export function sortLabel(sort: SearchSort, locale: Locale): string {
  if (sort === 'price_asc') return locale === 'mk' ? 'Цена: најниска прво' : 'Price: low to high'
  return locale === 'mk' ? 'Најнови прво' : 'Newest first'
}
