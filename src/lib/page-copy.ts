import type { Locale } from './domain'
import { formatNumber } from './format'
import { t } from './i18n'
import { toExcerpt, toPlainLine } from './text'

/** Sanitized plain single-line copy clamped to a word boundary for metadata/cards. */
export function cleanSummaryText(value: string | null | undefined, maxLength: number): string {
  const plain = toPlainLine(value)
  if (!plain) return ''
  return toExcerpt(plain, maxLength) ?? plain.slice(0, maxLength).trimEnd()
}

export function resultCountPhrase(locale: Locale, total: number): string {
  const word = t(locale, total === 1 ? 'search.result' : 'search.results')
  return `${formatNumber(total, locale)} ${word}`
}

export function activeListingsWord(locale: Locale, total: number): string {
  if (locale === 'mk') return total === 1 ? 'активен оглас' : 'активни огласи'
  return total === 1 ? 'active listing' : 'active listings'
}

export function activeListingsPhrase(locale: Locale, total: number): string {
  return `${formatNumber(total, locale)} ${activeListingsWord(locale, total)}`
}

/** Shared meta description for curated hubs and clean category-only search landings. */
export function categoryLandingDescription(
  locale: Locale,
  categoryLabel: string,
  total?: number | null,
): string {
  const title = categoryLabel.trim()
  const hasCount = typeof total === 'number' && Number.isFinite(total) && total > 0
  if (locale === 'mk') {
    const intro = hasCount
      ? `${activeListingsPhrase(locale, total)} во категоријата ${title} на reklama55`
      : `Активни огласи во категоријата ${title} на reklama55`
    return `${intro}: најнови понуди, цени и локации низ Македонија.`
  }
  const intro = hasCount
    ? `${activeListingsPhrase(locale, total)} in ${title} on reklama55`
    : `Browse active ${title} listings on reklama55`
  return `${intro}: the latest offers, prices and locations across North Macedonia.`
}
