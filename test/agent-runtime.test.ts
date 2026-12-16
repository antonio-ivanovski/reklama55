import { describe, expect, test } from 'bun:test'

import { tool } from 'ai'
import { z } from 'zod'

import {
  AGENT_READ_ONLY_TOOL_NAMES,
  AgentToolCallLimitError,
  buildAgentRuntimeTelemetry,
  createAgentToolCallGuard,
  extractOpenCodeUsage,
  getAgentRuntimePolicy,
  guardAgentTools,
  planAgentRuntimeStep,
  selectReadOnlyAgentTools,
} from '#/server/agent/runtime.server'
import type { AgentTools } from '#/server/agent/tools.server'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe('agent runtime policy', () => {
  test('separates interactive chat bounds from read-only delegated bounds', () => {
    const interactive = getAgentRuntimePolicy('interactive')
    expect(interactive).toMatchObject({
      mode: 'interactive',
      readOnly: false,
      model: 'deepseek-v4.1-flash',
      reasoning: 'low',
      maxSteps: 8,
      maxServerToolCalls: 12,
      maxOutputTokens: 1_400,
      toolCallConcurrency: 2,
      maxRetries: 1,
    })
    expect(interactive.timeout).toEqual({
      totalMs: 60_000,
      stepMs: 30_000,
      firstChunkMs: 20_000,
      chunkMs: 15_000,
      toolMs: 20_000,
    })

    const delegated = getAgentRuntimePolicy('delegated')
    expect(delegated).toMatchObject({
      mode: 'delegated',
      readOnly: true,
      model: interactive.model,
      reasoning: interactive.reasoning,
      maxServerToolCalls: 6,
    })
    expect(delegated.maxSteps).toBeLessThan(interactive.maxSteps)
    expect(delegated.maxOutputTokens).toBeLessThan(interactive.maxOutputTokens)
    expect(delegated.timeout.totalMs).toBeLessThan(interactive.timeout.totalMs)
  })

  test('forces the last step text-only and stops tools when the call budget is exhausted', () => {
    const policy = getAgentRuntimePolicy('interactive')
    const guard = createAgentToolCallGuard(policy.maxServerToolCalls)
    expect(planAgentRuntimeStep({ policy, guard, stepNumber: policy.maxSteps - 2 })).toEqual({})
    expect(planAgentRuntimeStep({ policy, guard, stepNumber: policy.maxSteps - 1 })).toEqual({
      toolChoice: 'none',
    })
    for (let index = 0; index < policy.maxServerToolCalls; index += 1) {
      expect(guard.tryAcquire()).toBe(true)
    }
    expect(planAgentRuntimeStep({ policy, guard, stepNumber: 0 })).toEqual({
      toolChoice: 'none',
    })
  })
})

describe('agent read-only tool selection', () => {
  test('explicitly selects only server reads and never client actions or delegation', () => {
    const names = [
      ...AGENT_READ_ONLY_TOOL_NAMES,
      'apply_search',
      'open_ad',
      'toggle_saved_ad',
      'compare_ads',
      'delegate',
    ]
    const tools = Object.fromEntries(names.map((name) => [name, { name }])) as unknown as AgentTools
    const selected = selectReadOnlyAgentTools(tools)
    const selectedRecord = selected as unknown as Record<string, unknown>
    const toolRecord = tools as unknown as Record<string, unknown>

    expect(Object.keys(selected)).toEqual([
      'search_ads',
      'get_ad',
      'get_filter_options',
      'list_categories',
      'list_cities',
      'get_price_context',
      'get_similar_ads',
    ])
    for (const name of AGENT_READ_ONLY_TOOL_NAMES) {
      expect(selectedRecord[name]).toBe(toolRecord[name])
    }
    for (const name of ['apply_search', 'open_ad', 'toggle_saved_ad', 'compare_ads', 'delegate']) {
      expect(Object.keys(selected)).not.toContain(name)
    }
  })
})

describe('agent tool call guard', () => {
  test('caps parallel calls before work starts and keeps guards request-local', async () => {
    const started: number[] = []
    const gate = deferred()
    const fakeRead = tool({
      description: 'Fake read tool',
      inputSchema: z.object({ id: z.number() }),
      execute: async ({ id }) => {
        started.push(id)
        await gate.promise
        return { id }
      },
    })
    const fakeClientAction = tool({
      description: 'Fake client action',
      inputSchema: z.object({ id: z.number() }),
    })
    const guard = createAgentToolCallGuard(2)
    const wrapped = guardAgentTools(
      { search_ads: fakeRead, get_ad: fakeRead, apply_search: fakeClientAction },
      guard,
    )
    const options = { toolCallId: 'call-1', messages: [], context: {} }

    expect(wrapped.search_ads.description).toBe(fakeRead.description)
    expect(wrapped.search_ads.inputSchema).toBe(fakeRead.inputSchema)
    expect(wrapped.apply_search).toBe(fakeClientAction)

    const first = wrapped.search_ads.execute({ id: 1 }, options)
    const second = wrapped.get_ad.execute({ id: 2 }, options)
    expect(() => wrapped.search_ads.execute({ id: 3 }, options)).toThrow(AgentToolCallLimitError)
    expect(started).toEqual([1, 2])
    expect(guard.snapshot()).toEqual({ used: 2, blocked: 1 })
    expect(guard.exhausted()).toBe(true)

    gate.resolve()
    await Promise.all([first, second])
    expect(started).toEqual([1, 2])

    const otherGuard = createAgentToolCallGuard(1)
    expect(otherGuard.tryAcquire()).toBe(true)
    expect(otherGuard.tryAcquire()).toBe(false)
    expect(otherGuard.snapshot()).toEqual({ used: 1, blocked: 1 })
    expect(() => createAgentToolCallGuard(0)).toThrow(RangeError)
  })
})

describe('agent runtime telemetry', () => {
  test('logs bounded aggregate counts and elapsed time without raw tool payloads', () => {
    const guard = createAgentToolCallGuard(2)
    expect(guard.tryAcquire()).toBe(true)
    expect(guard.tryAcquire()).toBe(true)
    expect(guard.tryAcquire()).toBe(false)

    const telemetry = buildAgentRuntimeTelemetry({ toolCalls: 5, guard, elapsedMs: 1234.9 })
    expect(telemetry).toEqual({
      elapsedMs: 1234,
      toolCalls: { total: 5, server: 2, blocked: 1 },
    })
    expect(Object.keys(telemetry)).toEqual(['elapsedMs', 'toolCalls'])
    expect(Object.keys(telemetry.toolCalls)).toEqual(['total', 'server', 'blocked'])
    expect(buildAgentRuntimeTelemetry({ toolCalls: 1e9, guard, elapsedMs: 1e12 })).toEqual({
      elapsedMs: 3_600_000,
      toolCalls: { total: 9_999, server: 2, blocked: 1 },
    })
    expect(buildAgentRuntimeTelemetry({ toolCalls: Number.NaN, guard, elapsedMs: -5 })).toEqual({
      elapsedMs: 0,
      toolCalls: { total: 0, server: 2, blocked: 1 },
    })
  })

  test('extracts only numeric usage fields from provider metadata', () => {
    expect(extractOpenCodeUsage(null)).toBeUndefined()
    expect(
      extractOpenCodeUsage({
        opencode: {
          usage: {
            cost: 0.01,
            listCost: 0.02,
            billingSource: 'allowance',
            allowance: 0.5,
            tokens: { input: 100, output: 50, cached: 999 },
            rawPrompt: 'private text',
          },
          other: 'drop',
        },
      }),
    ).toEqual({
      cost: 0.01,
      listCost: 0.02,
      billingSource: 'allowance',
      allowance: 0.5,
      tokens: { input: 100, output: 50 },
    })
  })
})
