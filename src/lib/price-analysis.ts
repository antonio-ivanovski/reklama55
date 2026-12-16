import type { PriceReliability, PriceStats } from './price-context'

const LOG_MAD_SCALE = 1.4826

/**
 * Outlier trimming operates on natural-log prices so a single very high (or
 * very low) listing cannot drag statistics on skewed price distributions.
 * The lower fence is tighter than the upper fence because high-price outliers
 * are more common and need more room before trimming.
 */
export const OUTLIER_LOG_LOWER_K = 3
export const OUTLIER_LOG_UPPER_K = 4.5
export const OUTLIER_MIN_SAMPLE = 4
/** When MAD/IQR are zero (heavily tied sample), keep prices within ±10× median. */
export const DEGENERATE_LOG_FENCE_FACTOR = 10

/**
 * Conservative analysis reliability fences around a cohort/model typical range.
 * Ordinary listings near the typical range stay `ok`; extreme below/above are
 * marked suspicious for analysis/agents while the UI hides the context.
 */
export const RELIABILITY_LOWER_FACTOR = 0.25
export const RELIABILITY_UPPER_FACTOR = 4

export interface PriceReliabilityFences {
  lower: number
  upper: number
}

function validSortedPrices(prices: readonly number[]): number[] {
  return prices
    .filter((price) => Number.isFinite(price) && price > 0)
    .toSorted((left, right) => left - right)
}

function medianValue(values: readonly number[]): number {
  const sorted = values.toSorted((left, right) => left - right)
  const length = sorted.length
  if (length === 0) return 0
  const middle = Math.floor(length / 2)
  if (length % 2 === 1) return sorted[middle] ?? 0
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

function quantileValue(sorted: readonly number[], quantile: number): number {
  const length = sorted.length
  if (length === 0) return 0
  if (length === 1) return sorted[0] ?? 0
  const clamped = Math.min(1, Math.max(0, quantile))
  const index = (length - 1) * clamped
  const lowerIndex = Math.floor(index)
  const upperIndex = Math.ceil(index)
  const lower = sorted[lowerIndex] ?? 0
  const upper = sorted[upperIndex] ?? lower
  if (lowerIndex === upperIndex) return lower
  return lower + (upper - lower) * (index - lowerIndex)
}

/**
 * Removes wide statistical outliers from positive prices using a log-price
 * median/MAD fence (kLower 3, kUpper 4.5). Deviance is scaled by 1.4826 to
 * approximate a normal sigma. Falls back to a log IQR fence when MAD is zero;
 * when the sample is completely degenerate, values within a 10× median band
 * are kept. Samples below four values are returned sorted without trimming.
 */
export function trimPriceOutliers(prices: readonly number[]): number[] {
  const sorted = validSortedPrices(prices)
  if (sorted.length < OUTLIER_MIN_SAMPLE) return sorted

  const logs = sorted.map((price) => Math.log(price))
  const center = medianValue(logs)
  const deviations = logs.map((value) => Math.abs(value - center))
  let sigma = LOG_MAD_SCALE * medianValue(deviations)
  if (!(sigma > 0) || !Number.isFinite(sigma)) {
    const q1 = quantileValue(logs, 0.25)
    const q3 = quantileValue(logs, 0.75)
    sigma = (q3 - q1) / 1.349
  }

  let lowerLog: number
  let upperLog: number
  if (sigma > 0 && Number.isFinite(sigma)) {
    lowerLog = center - OUTLIER_LOG_LOWER_K * sigma
    upperLog = center + OUTLIER_LOG_UPPER_K * sigma
  } else {
    const factorLog = Math.log(DEGENERATE_LOG_FENCE_FACTOR)
    lowerLog = center - factorLog
    upperLog = center + factorLog
  }

  const kept = sorted.filter((price) => {
    const log = Math.log(price)
    return log >= lowerLog && log <= upperLog
  })
  return kept.length > 0 ? kept : sorted
}

/**
 * Builds robust summary statistics from positive finite EUR prices after wide
 * log-price outlier trimming. `sampleSize` counts retained non-outlier prices,
 * `min`/`max` are observed retained values, and `typicalLow`/`typicalHigh` are
 * the P25/P75 quartiles rounded deterministically to whole EUR. The median
 * keeps the existing rule: exact middle value for odd samples, rounded mean of
 * the two middle values for even samples.
 */
export function summarizePrices(prices: readonly number[]): PriceStats | null {
  const trimmed = trimPriceOutliers(prices)
  if (trimmed.length === 0) return null

  const min = trimmed[0] ?? 0
  const max = trimmed[trimmed.length - 1] ?? 0
  const middle = Math.floor(trimmed.length / 2)
  let median: number
  if (trimmed.length % 2 === 1) {
    median = trimmed[middle] ?? 0
  } else {
    median = Math.round(((trimmed[middle - 1] ?? 0) + (trimmed[middle] ?? 0)) / 2)
  }
  median = Math.min(max, Math.max(min, median))
  const typicalLow = Math.min(median, Math.round(quantileValue(trimmed, 0.25)))
  const typicalHigh = Math.max(median, Math.round(quantileValue(trimmed, 0.75)))

  return {
    sampleSize: trimmed.length,
    min,
    median,
    max,
    typicalLow,
    typicalHigh,
    currency: 'EUR',
  }
}

/** Conservative lower/upper analysis fences derived from the typical range. */
export function reliabilityFencesFromStats(
  stats: Pick<PriceStats, 'typicalLow' | 'typicalHigh'>,
): PriceReliabilityFences {
  return {
    lower: stats.typicalLow > 0 ? stats.typicalLow * RELIABILITY_LOWER_FACTOR : 0,
    upper: stats.typicalHigh > 0 ? stats.typicalHigh * RELIABILITY_UPPER_FACTOR : 0,
  }
}

/**
 * Classifies the current ad price against an analysis fence. Non-positive or
 * non-finite prices are suspicious-low; prices below the lower fence are
 * suspicious-low and above the upper fence suspicious-high.
 */
export function assessPriceReliability(
  adPrice: number,
  fences: PriceReliabilityFences,
): PriceReliability {
  if (!Number.isFinite(adPrice) || adPrice <= 0) return 'suspicious-low'
  if (!Number.isFinite(fences.lower) || !Number.isFinite(fences.upper)) return 'ok'
  if (adPrice < fences.lower) return 'suspicious-low'
  if (adPrice > fences.upper) return 'suspicious-high'
  return 'ok'
}
