export const NAME_BUDGET = 30
export const TOOL_DESCRIPTION_BUDGET = 500
export const PARAM_DESCRIPTION_BUDGET = 150
export const OUTPUT_BUDGET = 1500
export const PAYLOAD_BUDGET = OUTPUT_BUDGET

export const JSON_LIMITS = {
  name: NAME_BUDGET,
  toolDescription: TOOL_DESCRIPTION_BUDGET,
  paramDescription: PARAM_DESCRIPTION_BUDGET,
  outputChars: OUTPUT_BUDGET,
} as const

export interface ToolErrorOptions {
  code?: string
  retryable?: boolean
  cause?: unknown
}

export class ToolError extends Error {
  readonly code: string
  readonly retryable: boolean

  constructor(message: string, options: ToolErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'ToolError'
    this.code = options.code ?? 'TOOL_ERROR'
    this.retryable = options.retryable ?? false
  }
}

export function toolError(message: string, code = 'TOOL_ERROR', retryable = false): ToolError {
  return new ToolError(message, { code, retryable })
}

export interface ToolErrorResult {
  error: string
  code: string
  retryable: boolean
}

export function isToolError(error: unknown): error is ToolError {
  return error instanceof ToolError
}

export function toErrorResult(error: unknown): ToolErrorResult {
  if (error instanceof ToolError) {
    return { error: error.message, code: error.code, retryable: error.retryable }
  }
  if (error instanceof Error) {
    return {
      error: error.message || 'Tool execution failed.',
      code: 'TOOL_ERROR',
      retryable: false,
    }
  }
  if (typeof error === 'string') {
    return { error, code: 'TOOL_ERROR', retryable: false }
  }
  return {
    error: serializeOutput(error) || 'Tool execution failed.',
    code: 'TOOL_ERROR',
    retryable: false,
  }
}

export function serializeOutput(value: unknown): string {
  try {
    return JSON.stringify(value) ?? ''
  } catch {
    return String(value)
  }
}

/** Length of the serialized output, matching the 1,500-character tool output budget. */
export function measureOutput(value: unknown): number {
  return serializeOutput(value).length
}

/** Shortens text to at most `maxChars`, ending with an ellipsis when cut. */
export function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  if (maxChars === 1) return '…'
  return `${text.slice(0, maxChars - 1).trimEnd()}…`
}

export function clampList<T>(items: readonly T[], maxItems: number): T[] {
  if (maxItems <= 0) return []
  return items.slice(0, maxItems)
}

export function assertOutputBudget(value: unknown, label = 'Tool output'): void {
  const size = measureOutput(value)
  if (size > OUTPUT_BUDGET) {
    throw new ToolError(
      `${label} is ${size} characters; the limit is ${OUTPUT_BUDGET}. Return fewer or shorter fields.`,
      { code: 'OUTPUT_BUDGET_EXCEEDED', retryable: false },
    )
  }
}

export type OutputBudgetFallback = string | ((serialized: string, limit: number) => string)

const DEFAULT_BUDGET_FALLBACK =
  'Output exceeded the character limit. Request fewer items or a narrower selection.'

/**
 * Returns `value` unchanged when it fits the output budget; otherwise returns a
 * fallback string (truncated to the budget) so a serializer never emits an
 * oversized payload.
 */
export function fitOutputBudget<T>(
  value: T,
  fallback: OutputBudgetFallback = DEFAULT_BUDGET_FALLBACK,
): T | string {
  if (measureOutput(value) <= OUTPUT_BUDGET) return value
  const serialized = serializeOutput(value)
  const message = typeof fallback === 'function' ? fallback(serialized, OUTPUT_BUDGET) : fallback
  return truncateText(message, OUTPUT_BUDGET)
}
