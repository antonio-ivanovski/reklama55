import type { AdSpec } from './domain'
import { MAX_AREA_SQM, MIN_AREA_SQM } from './listing-facts'

const LOG_MAD_SCALE = 1.4826
const TRIM_SIGMA = 2.5

export const MIN_REGRESSION_SAMPLES = 8
export const MAX_REGRESSION_SAMPLE = 60
export const REGRESSION_TRIM_PASSES = 2
export const REGRESSION_MIN_DISTINCT_VALUES = 3
export const REGRESSION_EXTRAPOLATION_FRACTION = 0.2
/** Normal 25th–75th percentile half-width in log space (0.6745 · sigma). */
export const REGRESSION_TYPICAL_Z = 0.6745
export const REGRESSION_MIN_LOG_SIGMA = 0.15
const REGRESSION_RIDGE_LAMBDA = 1e-8
export const MAX_MILEAGE_KM = 2_000_000
export const MIN_VEHICLE_YEAR = 1900
export const MAX_VEHICLE_YEAR = 2100

export interface SlopeBounds {
  min: number
  max: number
}

/** Log-price slope per year: newer cars should not get dramatically cheaper. */
export const CAR_YEAR_SLOPE_BOUNDS: SlopeBounds = { min: -0.02, max: 0.5 }
/** Log-price slope per 100,000 km: higher mileage should not raise price sharply. */
export const CAR_MILEAGE_SLOPE_BOUNDS: SlopeBounds = { min: -2.5, max: 0.02 }
/** Log-price elasticity with respect to area (log area feature). */
export const PROPERTY_AREA_SLOPE_BOUNDS: SlopeBounds = { min: 0.05, max: 2.5 }

export interface RegressionSample {
  features: readonly number[]
  price: number
}

export interface RegressionPrediction {
  /** Rounded central estimate in EUR. */
  prediction: number
  /** Rounded P25/P75 prediction bounds in EUR. */
  typicalLow: number
  typicalHigh: number
}

export interface RegressionFeatureStat {
  min: number
  max: number
  mean: number
}

export interface LogLinearRegressionFit {
  intercept: number
  /** Slopes in original feature units. */
  coefficients: readonly number[]
  featureCount: number
  sampleSize: number
  residualSigma: number
  featureStats: readonly RegressionFeatureStat[]
  featureScales: readonly number[]
}

export interface RegressionPriceEstimate {
  sampleSize: number
  min: number
  median: number
  max: number
  typicalLow: number
  typicalHigh: number
}

export interface FitRegressionOptions {
  minSamples?: number
  slopeBounds?: readonly SlopeBounds[]
}

export interface CarPriceRegressionSample {
  price: number
  year: number | null
  mileageKm: number | null
}

export interface PropertyPriceRegressionSample {
  price: number
  areaSqm: number | null
}

const YEAR_LABEL_PATTERN = /година|производство|\byear\b/i
const MILEAGE_LABEL_PATTERN = /километр|миља|милји|mileage|\bkm\b|\bкм\b/i
const MILEAGE_TEXT_PATTERN = /(\d+(?:[\s\u00A0'.,]\d+)*)\s*(?:km|км|kilometri|километри)\b/i

/**
 * Parses a locale-formatted number token from free text (e.g. "80,5 m²",
 * "190.000 km", "2018 г."). Handles dot/comma thousands vs decimal separators
 * deterministically without locale APIs.
 */
export function parseLocalizedNumberText(raw: string): number | null {
  const spaced = raw.replace(/\s+/g, ' ')
  const match = spaced.match(/\d+(?:[ \u00A0'.,]\d+)*/)
  if (!match?.[0]) return null
  const token = match[0].replace(/[ \u00A0']/g, '')
  const hasComma = token.includes(',')
  const hasDot = token.includes('.')
  let normalized: string
  if (hasComma && hasDot) {
    const lastComma = token.lastIndexOf(',')
    const lastDot = token.lastIndexOf('.')
    normalized =
      lastComma > lastDot
        ? token.replaceAll('.', '').replaceAll(',', '.')
        : token.replaceAll(',', '')
  } else if (hasComma || hasDot) {
    const separator = hasComma ? ',' : '.'
    const parts = token.split(separator)
    if (parts.length === 2 && parts[1]?.length === 3 && (parts[0]?.length ?? 0) <= 3) {
      normalized = parts.join('')
    } else if (parts.length > 2) {
      normalized = parts.join('')
    } else {
      normalized = parts.join('.')
    }
  } else {
    normalized = token
  }
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function validYear(value: number | null | undefined): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_VEHICLE_YEAR &&
    value <= MAX_VEHICLE_YEAR
  )
}

function validMileage(value: number | null | undefined): value is number {
  return (
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_MILEAGE_KM
  )
}

export function parseVehicleYearFromSpecs(
  specs: readonly string[],
  detailSpecs?: readonly AdSpec[],
): number | null {
  if (detailSpecs) {
    for (const spec of detailSpecs) {
      if (!YEAR_LABEL_PATTERN.test(spec.label)) continue
      const match = spec.value.match(/\b(\d{4})\b/)
      const parsed = match?.[1] ? Number(match[1]) : null
      if (validYear(parsed)) return parsed
    }
  }
  for (const raw of specs) {
    for (const match of raw.matchAll(/\b(\d{4})\b/g)) {
      const parsed = match[1] ? Number(match[1]) : null
      if (validYear(parsed)) return parsed
    }
  }
  return null
}

export function parseMileageKm(
  specs: readonly string[],
  detailSpecs?: readonly AdSpec[],
): number | null {
  if (detailSpecs) {
    for (const spec of detailSpecs) {
      if (!MILEAGE_LABEL_PATTERN.test(spec.label)) continue
      const parsed = parseLocalizedNumberText(spec.value)
      if (validMileage(parsed)) return parsed
    }
  }
  for (const raw of specs) {
    const match = raw.match(MILEAGE_TEXT_PATTERN)
    if (!match?.[1]) continue
    const parsed = parseLocalizedNumberText(match[1])
    if (validMileage(parsed)) return parsed
  }
  return null
}

function medianValue(values: readonly number[]): number {
  if (values.length === 0) return 0
  const sorted = values.toSorted((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

function solveLinearSystem(matrix: number[][], vector: number[]): number[] | null {
  const size = vector.length
  const augmented = matrix.map((row, index) => [...row.slice(0, size), vector[index] ?? 0])
  for (let column = 0; column < size; column += 1) {
    let pivotRow = column
    let pivotAbs = Math.abs(augmented[column]?.[column] ?? 0)
    for (let row = column + 1; row < size; row += 1) {
      const candidate = Math.abs(augmented[row]?.[column] ?? 0)
      if (candidate > pivotAbs) {
        pivotAbs = candidate
        pivotRow = row
      }
    }
    if (pivotAbs < 1e-10) return null
    if (pivotRow !== column) {
      const temp = augmented[column]
      augmented[column] = augmented[pivotRow] ?? []
      augmented[pivotRow] = temp ?? []
    }
    const pivot = augmented[column]?.[column] ?? 0
    for (let row = column + 1; row < size; row += 1) {
      const target = augmented[row]
      if (!target) continue
      const factor = (target[column] ?? 0) / pivot
      if (factor === 0) continue
      for (let index = column; index <= size; index += 1) {
        target[index] = (target[index] ?? 0) - factor * (augmented[column]?.[index] ?? 0)
      }
    }
  }
  const solution = Array.from({ length: size }, () => 0)
  for (let row = size - 1; row >= 0; row -= 1) {
    const target = augmented[row]
    if (!target) return null
    let value = target[size] ?? 0
    for (let column = row + 1; column < size; column += 1) {
      value -= (target[column] ?? 0) * (solution[column] ?? 0)
    }
    const pivot = target[row] ?? 0
    if (Math.abs(pivot) < 1e-10) return null
    solution[row] = value / pivot
  }
  return solution.every((value) => Number.isFinite(value)) ? solution : null
}

interface PreparedFit {
  fit: LogLinearRegressionFit
  residuals: number[]
}

function fitOls(
  samples: readonly RegressionSample[],
  featureCount: number,
  minSamples: number,
): PreparedFit | null {
  if (featureCount < 1 || samples.length < minSamples) return null
  const n = samples.length
  for (let featureIndex = 0; featureIndex < featureCount; featureIndex += 1) {
    const distinct = new Set<number>()
    for (const sample of samples) {
      const value = sample.features[featureIndex]
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      distinct.add(value)
    }
    if (distinct.size < REGRESSION_MIN_DISTINCT_VALUES) return null
  }

  const means: number[] = []
  const scales: number[] = []
  const featureStats: RegressionFeatureStat[] = []
  for (let featureIndex = 0; featureIndex < featureCount; featureIndex += 1) {
    let sum = 0
    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    for (const sample of samples) {
      const value = sample.features[featureIndex] ?? 0
      sum += value
      if (value < min) min = value
      if (value > max) max = value
    }
    const mean = sum / n
    let variance = 0
    for (const sample of samples) {
      const value = sample.features[featureIndex] ?? 0
      variance += (value - mean) ** 2
    }
    const scale = Math.sqrt(variance / n)
    if (!Number.isFinite(scale) || scale < 1e-12) return null
    means.push(mean)
    scales.push(scale)
    featureStats.push({ min, max, mean })
  }

  const parameterCount = featureCount + 1
  const normal: number[][] = Array.from({ length: parameterCount }, () =>
    Array.from({ length: parameterCount }, () => 0),
  )
  const rhs: number[] = Array.from({ length: parameterCount }, () => 0)
  const logPrices: number[] = []

  for (const sample of samples) {
    if (!Number.isFinite(sample.price) || sample.price <= 0) return null
    const logPrice = Math.log(sample.price)
    logPrices.push(logPrice)
    const row: number[] = [1]
    for (let featureIndex = 0; featureIndex < featureCount; featureIndex += 1) {
      const mean = means[featureIndex] ?? 0
      const scale = scales[featureIndex] ?? 1
      row.push(((sample.features[featureIndex] ?? 0) - mean) / scale)
    }
    for (let rowIndex = 0; rowIndex < parameterCount; rowIndex += 1) {
      const value = row[rowIndex] ?? 0
      rhs[rowIndex] = (rhs[rowIndex] ?? 0) + value * logPrice
      const normalRow = normal[rowIndex]
      if (!normalRow) return null
      for (let column = 0; column < parameterCount; column += 1) {
        normalRow[column] = (normalRow[column] ?? 0) + value * (row[column] ?? 0)
      }
    }
  }
  for (let index = 1; index < parameterCount; index += 1) {
    const normalRow = normal[index]
    if (!normalRow) return null
    normalRow[index] = (normalRow[index] ?? 0) + REGRESSION_RIDGE_LAMBDA * n
  }

  const beta = solveLinearSystem(normal, rhs)
  if (!beta) return null
  const intercept = beta[0] ?? 0
  const standardizedSlopes = beta.slice(1)
  const coefficients = standardizedSlopes.map((slope, index) => {
    const scale = scales[index] ?? 1
    return slope / scale
  })
  let originalIntercept = intercept
  for (let index = 0; index < coefficients.length; index += 1) {
    originalIntercept -= (coefficients[index] ?? 0) * (means[index] ?? 0)
  }
  if (
    !Number.isFinite(originalIntercept) ||
    !coefficients.every((coefficient) => Number.isFinite(coefficient))
  ) {
    return null
  }

  const residuals = samples.map((sample) => {
    const logPrice = Math.log(sample.price)
    let prediction = originalIntercept
    for (let index = 0; index < featureCount; index += 1) {
      prediction += (coefficients[index] ?? 0) * (sample.features[index] ?? 0)
    }
    return logPrice - prediction
  })

  const fit: LogLinearRegressionFit = {
    intercept: originalIntercept,
    coefficients,
    featureCount,
    sampleSize: n,
    residualSigma: 0,
    featureStats,
    featureScales: scales,
  }
  return { fit, residuals }
}

function finalizeFit(
  prepared: PreparedFit,
  samples: readonly RegressionSample[],
  slopeBounds: readonly SlopeBounds[] | undefined,
): LogLinearRegressionFit | null {
  const { fit, residuals } = prepared
  const parameterCount = fit.featureCount + 1
  if (fit.sampleSize <= parameterCount + 1) return null
  if (slopeBounds) {
    if (slopeBounds.length !== fit.featureCount) return null
    for (let index = 0; index < fit.featureCount; index += 1) {
      const coefficient = fit.coefficients[index]
      const bounds = slopeBounds[index]
      if (
        coefficient === undefined ||
        !bounds ||
        !Number.isFinite(coefficient) ||
        coefficient < bounds.min ||
        coefficient > bounds.max
      ) {
        return null
      }
    }
  }

  const residualCenter = medianValue(residuals)
  const mad = medianValue(residuals.map((value) => Math.abs(value - residualCenter)))
  const madSigma = LOG_MAD_SCALE * mad
  let squaredSum = 0
  for (const residual of residuals) squaredSum += residual ** 2
  const rms = Math.sqrt(squaredSum / Math.max(1, samples.length - parameterCount))
  const residualSigma = Math.max(
    Number.isFinite(madSigma) ? madSigma : 0,
    Number.isFinite(rms) ? rms : 0,
    REGRESSION_MIN_LOG_SIGMA,
  )

  return { ...fit, residualSigma }
}

/**
 * Fits a robust log-linear regression on log(price) vs numeric features.
 * Quality gates: at least 8 valid samples (configurable), consistent feature
 * dimension, ≥3 distinct values per feature, full-rank normal equations, two
 * median/MAD residual trimming passes, at least 8 retained samples, and
 * optional slope sanity bounds. Returns null when any gate fails; never throws.
 */
export function fitRobustLogLinear(
  samples: readonly RegressionSample[],
  options: FitRegressionOptions = {},
): LogLinearRegressionFit | null {
  const minSamples = options.minSamples ?? MIN_REGRESSION_SAMPLES
  const first = samples[0]
  if (!first) return null
  const featureCount = first.features.length
  if (featureCount < 1) return null
  const valid: RegressionSample[] = []
  for (const sample of samples) {
    if (sample.features.length !== featureCount) return null
    if (!Number.isFinite(sample.price) || sample.price <= 0) return null
    if (
      sample.features.some((feature) => typeof feature !== 'number' || !Number.isFinite(feature))
    ) {
      return null
    }
    valid.push({ features: [...sample.features], price: sample.price })
  }
  if (valid.length < minSamples) return null

  let active = valid
  let prepared = fitOls(active, featureCount, minSamples)
  if (!prepared) return null

  for (let pass = 0; pass < REGRESSION_TRIM_PASSES; pass += 1) {
    const residuals = prepared.residuals
    const center = medianValue(residuals)
    const mad = medianValue(residuals.map((value) => Math.abs(value - center)))
    const sigma = LOG_MAD_SCALE * mad
    if (!(sigma > 1e-12) || !Number.isFinite(sigma)) break
    const threshold = TRIM_SIGMA * sigma
    const kept = active.filter((_, index) => {
      const residual = residuals[index] ?? 0
      return Math.abs(residual - center) <= threshold
    })
    if (kept.length === active.length) break
    if (kept.length < minSamples) return null
    const nextPrepared = fitOls(kept, featureCount, minSamples)
    if (!nextPrepared) return null
    active = kept
    prepared = nextPrepared
  }

  return finalizeFit(prepared, active, options.slopeBounds)
}

/**
 * Predicts the central estimate and typical P25/P75 range in EUR. Rejects
 * targets that fall more than 20% of the training range outside the observed
 * feature range (extreme extrapolation). The log-space interval widens for
 * sparse samples (dof factor), feature leverage and a minimum sigma floor.
 */
export function predictLogLinear(
  fit: LogLinearRegressionFit,
  features: readonly number[],
): RegressionPrediction | null {
  if (features.length !== fit.featureCount) return null
  let logPrediction = fit.intercept
  let maxNormalizedDistance = 0
  for (let index = 0; index < fit.featureCount; index += 1) {
    const feature = features[index]
    const stat = fit.featureStats[index]
    if (typeof feature !== 'number' || !Number.isFinite(feature) || !stat) return null
    const range = stat.max - stat.min
    if (!(range > 0)) return null
    const padding = range * REGRESSION_EXTRAPOLATION_FRACTION
    if (feature < stat.min - padding || feature > stat.max + padding) return null
    logPrediction += (fit.coefficients[index] ?? 0) * feature
    maxNormalizedDistance = Math.max(maxNormalizedDistance, Math.abs(feature - stat.mean) / range)
  }
  if (!Number.isFinite(logPrediction)) return null

  const n = fit.sampleSize
  const parameterCount = fit.featureCount + 1
  const remainingDof = n - parameterCount - 1
  if (n <= parameterCount + 1 || remainingDof < 1) return null
  const dofFactor = Math.sqrt(n / remainingDof)
  const baseSigma = Math.max(fit.residualSigma, REGRESSION_MIN_LOG_SIGMA)
  const sigmaPrediction =
    baseSigma * Math.sqrt(1 + 1 / n) * dofFactor * (1 + 0.25 * Math.min(2, maxNormalizedDistance))

  const rawPrediction = Math.round(Math.exp(logPrediction))
  const typicalLow = Math.max(
    1,
    Math.round(Math.exp(logPrediction - REGRESSION_TYPICAL_Z * sigmaPrediction)),
  )
  const typicalHigh = Math.max(
    typicalLow,
    Math.round(Math.exp(logPrediction + REGRESSION_TYPICAL_Z * sigmaPrediction)),
  )
  const prediction = Math.max(typicalLow, Math.min(typicalHigh, rawPrediction))
  if (
    !Number.isFinite(prediction) ||
    !Number.isFinite(typicalLow) ||
    !Number.isFinite(typicalHigh)
  ) {
    return null
  }
  return { prediction, typicalLow, typicalHigh }
}

function regressionEstimateFromPrediction(
  sampleSize: number,
  prediction: RegressionPrediction,
): RegressionPriceEstimate {
  return {
    sampleSize,
    min: prediction.typicalLow,
    median: prediction.prediction,
    max: prediction.typicalHigh,
    typicalLow: prediction.typicalLow,
    typicalHigh: prediction.typicalHigh,
  }
}

/**
 * Car regression fallback using year and mileage (per 100,000 km) features on
 * comparable brand+model samples. Requires valid target year/mileage and all
 * regression quality gates (including slope sanity and extrapolation guards).
 */
export function estimateCarPriceRegression(
  samples: readonly CarPriceRegressionSample[],
  target: { year: number | null; mileageKm: number | null },
): RegressionPriceEstimate | null {
  if (!validYear(target.year) || !validMileage(target.mileageKm)) return null
  const regressionSamples: RegressionSample[] = []
  for (const sample of samples) {
    if (!Number.isFinite(sample.price) || sample.price <= 0) continue
    if (!validYear(sample.year) || !validMileage(sample.mileageKm)) continue
    regressionSamples.push({
      features: [sample.year, sample.mileageKm / 100_000],
      price: sample.price,
    })
  }
  const fit = fitRobustLogLinear(regressionSamples, {
    slopeBounds: [CAR_YEAR_SLOPE_BOUNDS, CAR_MILEAGE_SLOPE_BOUNDS],
  })
  if (!fit) return null
  const prediction = predictLogLinear(fit, [target.year, target.mileageKm / 100_000])
  if (!prediction) return null
  return regressionEstimateFromPrediction(fit.sampleSize, prediction)
}

function validArea(value: number | null | undefined): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= MIN_AREA_SQM &&
    value <= MAX_AREA_SQM
  )
}

/**
 * Property regression fallback using log(area) as the single numeric feature on
 * a broad category/city sample. Requires valid target area and all quality gates.
 */
export function estimatePropertyPriceRegression(
  samples: readonly PropertyPriceRegressionSample[],
  target: { areaSqm: number | null },
): RegressionPriceEstimate | null {
  if (!validArea(target.areaSqm)) return null
  const regressionSamples: RegressionSample[] = []
  for (const sample of samples) {
    if (!Number.isFinite(sample.price) || sample.price <= 0) continue
    if (!validArea(sample.areaSqm)) continue
    regressionSamples.push({
      features: [Math.log(sample.areaSqm)],
      price: sample.price,
    })
  }
  const fit = fitRobustLogLinear(regressionSamples, {
    slopeBounds: [PROPERTY_AREA_SLOPE_BOUNDS],
  })
  if (!fit) return null
  const prediction = predictLogLinear(fit, [Math.log(target.areaSqm)])
  if (!prediction) return null
  return regressionEstimateFromPrediction(fit.sampleSize, prediction)
}
