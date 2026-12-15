/**
 * Parses numeric amounts that may use Macedonian/European thousands dots and
 * decimal commas, or English separators. Returns null for non-numeric text.
 */
export function parseNumericAmount(raw: string | null | undefined): number | null {
  if (raw == null) return null
  let cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/[^\d.,-]/g, '')
    .trim()
  if (!cleaned || cleaned === '-' || !/\d/.test(cleaned)) return null
  const negative = cleaned.startsWith('-')
  cleaned = cleaned.replace(/-/g, '')

  const lastDot = cleaned.lastIndexOf('.')
  const lastComma = cleaned.lastIndexOf(',')
  let normalized: string

  if (lastDot !== -1 && lastComma !== -1) {
    // Both separators: the last one is the decimal separator.
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.')
    } else {
      normalized = cleaned.replace(/,/g, '')
    }
  } else if (lastDot !== -1 || lastComma !== -1) {
    const separator = lastDot !== -1 ? '.' : ','
    const parts = cleaned.split(separator)
    if (parts.length > 2) {
      // Multiple separators mean thousands groups.
      normalized = parts.join('')
    } else {
      const [whole = '', fraction = ''] = parts
      // "33.500" / "1.500" are thousands; "12.5" is a decimal.
      const isThousands = fraction.length === 3 && whole.length >= 1 && whole.length <= 3
      normalized = isThousands ? `${whole}${fraction}` : `${whole}.${fraction}`
    }
  } else {
    normalized = cleaned
  }

  const value = Number(normalized)
  if (!Number.isFinite(value)) return null
  return negative ? -value : value
}
