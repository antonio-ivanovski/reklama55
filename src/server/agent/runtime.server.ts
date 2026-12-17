import { createOpenCode } from '@opencode/ai-sdk-provider'
import type { ToolExecutionOptions, ToolSet } from 'ai'

import type { AGENT_SERVER_TOOL_NAMES } from '#/lib/agent/chat'

import type { AgentTools } from './tools.server'

export const AGENT_MODEL = 'deepseek-v4.1-flash'
export const AGENT_REASONING = 'low' as const
export const AGENT_MAX_TOOL_STEPS = 8
const AGENT_USER_AGENT = 'reklama55-agent/1.0'

export type AgentRuntimeMode = 'interactive' | 'delegated' | 'draft'

export interface AgentRuntimeTimeout {
  totalMs: number
  stepMs: number
  firstChunkMs: number
  chunkMs: number
  toolMs: number
}

export interface AgentRuntimePolicy {
  readonly mode: AgentRuntimeMode
  readonly readOnly: boolean
  readonly model: string
  readonly reasoning: typeof AGENT_REASONING
  readonly maxSteps: number
  readonly maxServerToolCalls: number
  readonly maxOutputTokens: number
  readonly toolCallConcurrency: number
  readonly maxRetries: number
  readonly timeout: AgentRuntimeTimeout
}

export const AGENT_RUNTIME_POLICIES: Readonly<Record<AgentRuntimeMode, AgentRuntimePolicy>> = {
  interactive: {
    mode: 'interactive',
    readOnly: false,
    model: AGENT_MODEL,
    reasoning: AGENT_REASONING,
    maxSteps: AGENT_MAX_TOOL_STEPS,
    maxServerToolCalls: 12,
    maxOutputTokens: 1_400,
    toolCallConcurrency: 2,
    maxRetries: 1,
    timeout: {
      totalMs: 60_000,
      stepMs: 30_000,
      firstChunkMs: 20_000,
      chunkMs: 15_000,
      toolMs: 20_000,
    },
  },
  delegated: {
    mode: 'delegated',
    readOnly: true,
    model: AGENT_MODEL,
    reasoning: AGENT_REASONING,
    maxSteps: 4,
    maxServerToolCalls: 6,
    maxOutputTokens: 800,
    toolCallConcurrency: 2,
    maxRetries: 1,
    timeout: {
      totalMs: 30_000,
      stepMs: 20_000,
      firstChunkMs: 15_000,
      chunkMs: 10_000,
      toolMs: 15_000,
    },
  },
  draft: {
    mode: 'draft',
    readOnly: true,
    model: AGENT_MODEL,
    reasoning: AGENT_REASONING,
    maxSteps: 1,
    maxServerToolCalls: 0,
    maxOutputTokens: 16_384,
    toolCallConcurrency: 1,
    maxRetries: 1,
    timeout: {
      // One shared deadline covers discovery, product lookup and composition.
      totalMs: 60_000,
      stepMs: 45_000,
      firstChunkMs: 20_000,
      chunkMs: 15_000,
      toolMs: 1_000,
    },
  },
}

export function getAgentRuntimePolicy(mode: AgentRuntimeMode): AgentRuntimePolicy {
  return AGENT_RUNTIME_POLICIES[mode]
}

export function createAgentProvider(apiKey: string) {
  return createOpenCode({
    apiKey,
    headers: { 'User-Agent': AGENT_USER_AGENT },
  })
}

/**
 * Explicit allowlist for delegated, read-only execution: catalog reads only.
 * Client actions and any delegation tool are never included.
 */
export const AGENT_READ_ONLY_TOOL_NAMES = [
  'search_ads',
  'get_ad',
  'get_filter_options',
  'list_categories',
  'list_cities',
  'get_price_context',
  'get_similar_ads',
] as const satisfies readonly (typeof AGENT_SERVER_TOOL_NAMES)[number][]

export type AgentReadOnlyToolName = (typeof AGENT_READ_ONLY_TOOL_NAMES)[number]

export function selectReadOnlyAgentTools(
  tools: AgentTools,
): Pick<AgentTools, AgentReadOnlyToolName> {
  return {
    search_ads: tools.search_ads,
    get_ad: tools.get_ad,
    get_filter_options: tools.get_filter_options,
    list_categories: tools.list_categories,
    list_cities: tools.list_cities,
    get_price_context: tools.get_price_context,
    get_similar_ads: tools.get_similar_ads,
  }
}

export interface AgentToolCallGuard {
  readonly maxToolCalls: number
  tryAcquire(): boolean
  exhausted(): boolean
  snapshot(): { used: number; blocked: number }
}

export class AgentToolCallLimitError extends Error {
  readonly limit: number

  constructor(limit: number) {
    super(
      'Tool call budget reached for this run. Use the results already gathered and answer without more tool calls.',
    )
    this.name = 'AgentToolCallLimitError'
    this.limit = limit
  }
}

export function createAgentToolCallGuard(maxToolCalls: number): AgentToolCallGuard {
  if (!Number.isSafeInteger(maxToolCalls) || maxToolCalls < 1) {
    throw new RangeError('maxToolCalls must be a positive integer.')
  }
  let used = 0
  let blocked = 0
  return {
    maxToolCalls,
    tryAcquire() {
      if (used >= maxToolCalls) {
        blocked += 1
        return false
      }
      used += 1
      return true
    },
    exhausted: () => used >= maxToolCalls,
    snapshot: () => ({ used, blocked }),
  }
}

/**
 * Wraps executable tools with a request-local call guard. The synchronous
 * reservation keeps parallel calls under the aggregate cap; calls over budget
 * throw before the underlying executor runs.
 */
export function guardAgentTools<T extends ToolSet>(tools: T, guard: AgentToolCallGuard): T {
  const guarded = Object.fromEntries(
    Object.entries(tools).map(([name, definition]) => {
      const execute = definition.execute
      if (typeof execute !== 'function') return [name, definition]
      return [
        name,
        {
          ...definition,
          execute: (input: unknown, options: ToolExecutionOptions<unknown>) => {
            if (!guard.tryAcquire()) throw new AgentToolCallLimitError(guard.maxToolCalls)
            return execute(input, options)
          },
        },
      ]
    }),
  )
  return guarded as T
}

export function planAgentRuntimeStep(options: {
  policy: AgentRuntimePolicy
  guard: AgentToolCallGuard
  stepNumber: number
}): { toolChoice?: 'none' } {
  const { policy, guard, stepNumber } = options
  return stepNumber >= policy.maxSteps - 1 || guard.exhausted() ? { toolChoice: 'none' } : {}
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function extractOpenCodeUsage(
  providerMetadata: unknown,
): Record<string, unknown> | undefined {
  if (!isRecord(providerMetadata)) return undefined
  const opencode = providerMetadata.opencode
  if (!isRecord(opencode)) return undefined
  const usage = opencode.usage
  if (!isRecord(usage)) return undefined
  return {
    ...(typeof usage.cost === 'number' ? { cost: usage.cost } : {}),
    ...(typeof usage.listCost === 'number' ? { listCost: usage.listCost } : {}),
    ...(typeof usage.billingSource === 'string' ? { billingSource: usage.billingSource } : {}),
    ...(typeof usage.allowance === 'number' ? { allowance: usage.allowance } : {}),
    ...(isRecord(usage.tokens)
      ? {
          tokens: {
            ...(typeof usage.tokens.input === 'number' ? { input: usage.tokens.input } : {}),
            ...(typeof usage.tokens.output === 'number' ? { output: usage.tokens.output } : {}),
          },
        }
      : {}),
  }
}

const MAX_TELEMETRY_COUNT = 9_999
const MAX_TELEMETRY_ELAPSED_MS = 3_600_000

function boundedTelemetryNumber(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(Math.max(Math.trunc(value), 0), max)
}

export interface AgentRuntimeTelemetry {
  elapsedMs: number
  toolCalls: { total: number; server: number; blocked: number }
}

export function buildAgentRuntimeTelemetry(options: {
  toolCalls: number
  guard: AgentToolCallGuard
  elapsedMs: number
}): AgentRuntimeTelemetry {
  const snapshot = options.guard.snapshot()
  return {
    elapsedMs: boundedTelemetryNumber(options.elapsedMs, MAX_TELEMETRY_ELAPSED_MS),
    toolCalls: {
      total: boundedTelemetryNumber(options.toolCalls, MAX_TELEMETRY_COUNT),
      server: boundedTelemetryNumber(snapshot.used, MAX_TELEMETRY_COUNT),
      blocked: boundedTelemetryNumber(snapshot.blocked, MAX_TELEMETRY_COUNT),
    },
  }
}
