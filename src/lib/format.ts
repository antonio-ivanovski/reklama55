import type { CurrencyCode, Locale, Price, SearchSort } from './domain'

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

// Dates are rendered in North Macedonia time with explicit month names so server and browser
// always produce the same string (workerd has no Macedonian ICU data, browsers do) and no
// hydration mismatch occurs on SSR pages.
const DATE_TIME_ZONE = 'Europe/Skopje'

const MONTHS_SHORT: Record<Locale, readonly string[]> = {
  mk: [
    'јан.',
    'фев.',
    'мар.',
    'апр.',
    'мај',
    'јун.',
    'јул.',
    'авг.',
    'сеп.',
    'окт.',
    'ноем.',
    'дек.',
  ],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

const MONTHS_LONG: Record<Locale, readonly string[]> = {
  mk: [
    'јануари',
    'февруари',
    'март',
    'април',
    'мај',
    'јуни',
    'јули',
    'август',
    'септември',
    'октомври',
    'ноември',
    'декември',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
}

const skopjePartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: DATE_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

interface SkopjeDateParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

function skopjeDateParts(date: Date): SkopjeDateParts | null {
  const parts = skopjePartsFormatter.formatToParts(date)
  const read = (type: Intl.DateTimeFormatPartTypes) => {
    const value = parts.find((part) => part.type === type)?.value
    return value === undefined ? Number.NaN : Number(value)
  }
  const result = {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
  }
  if (Object.values(result).some((value) => !Number.isFinite(value))) return null
  if (result.hour === 24) result.hour = 0
  return result
}

export function formatDate(iso: string | null, locale: Locale): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = skopjeDateParts(date)
  if (!parts) return ''
  const month = MONTHS_SHORT[locale][parts.month - 1] ?? ''
  return `${parts.day} ${month} ${parts.year}`.replace(/\s+/g, ' ').trim()
}

export function formatDateTime(iso: string | null, locale: Locale): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = skopjeDateParts(date)
  if (!parts) return ''
  const month = MONTHS_LONG[locale][parts.month - 1] ?? ''
  const time = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`
  return `${parts.day} ${month} ${parts.year}, ${time}`.replace(/\s+/g, ' ').trim()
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
