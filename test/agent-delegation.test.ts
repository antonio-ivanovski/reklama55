import { expect, spyOn, test } from 'bun:test'

import {
  AGENT_DELEGATION_MAX_ANSWER_CHARS,
  AGENT_DELEGATION_OUTPUT_MAX_CHARS,
  agentDelegationInputSchema,
  agentDelegationResultSchema,
  agentDelegationSuccessSchema,
  buildAgentDelegationResult,
  extractAgentDelegationEvidence,
  isAgentDelegationFailure,
} from '#/lib/agent/delegation'
import {
  runAgentDelegation,
  type AgentDelegationGenerateText,
  type RunAgentDelegationOptions,
} from '#/server/agent/delegation.server'
import { buildDelegatedAgentSystemPrompt } from '#/server/agent/prompt.server'
import { AGENT_READ_ONLY_TOOL_NAMES, getAgentRuntimePolicy } from '#/server/agent/runtime.server'

function listing(id: number, overrides: Record<string, unknown> = {}) {
  return { id, title: `Listing ${id}`, priceText: `${id} €`, location: 'Skopje', ...overrides }
}

const toolResult = (toolName: string, output: unknown, type = 'tool-result') => ({
  type,
  toolName,
  output,
})

type Position = 'below' | 'around' | 'above'
type Reliability = 'ok' | 'suspicious-low' | 'suspicious-high'
type Basis = 'cohort' | 'model-regression'
const contextResult = (
  adId: number,
  position: Position = 'around',
  sampleSize = 12,
  median = 7400,
  min = 5200,
  max = 9900,
  currency = 'EUR',
  reliability: Reliability = 'ok',
  basis: Basis = 'cohort',
) =>
  toolResult('get_price_context', {
    adId,
    context: {
      currency,
      position,
      reliability,
      basis,
      sampleSize,
      median,
      min,
      max,
      typicalLow: min,
      typicalHigh: max,
    },
  })

const asGenerateText = (run: (options: Record<string, unknown>) => Promise<unknown>) =>
  run as unknown as AgentDelegationGenerateText

const runDelegation = (overrides: Partial<RunAgentDelegationOptions>) =>
  runAgentDelegation({ question: 'show cars', apiKey: 'test-key', ...overrides })

test('delegation input trims, defaults locale and keeps output valid compact JSON', () => {
  expect(agentDelegationInputSchema.parse({ question: '  Find a Passat  ' })).toEqual({
    question: 'Find a Passat',
    locale: 'mk',
  })
  expect(agentDelegationInputSchema.parse({ question: 'Барам кола', locale: 'en' }).locale).toBe(
    'en',
  )
  for (const input of [
    { question: '  x  ' },
    { question: 'a'.repeat(501) },
    { question: 'ok', locale: 'de' },
  ]) {
    expect(agentDelegationInputSchema.safeParse(input).success).toBe(false)
  }
  const long = [1, 2, 3, 4].map((id) =>
    listing(id, {
      title: `T${id} ${'x'.repeat(150)}`,
      priceText: `€ ${'9'.repeat(30)}`,
      location: 'L'.repeat(60),
      category: 'C'.repeat(60),
    }),
  )
  const result = buildAgentDelegationResult({
    answer: 'A'.repeat(600),
    locale: 'en',
    toolResults: [
      toolResult('search_ads', { items: long }),
      contextResult(1, 'around', 12, 1000, 800, 1200),
      contextResult(2, 'below', 4, 900, 700, 1100),
    ],
  })
  expect(isAgentDelegationFailure(result)).toBe(false)
  if (isAgentDelegationFailure(result)) return
  const json = JSON.stringify(result)
  const parsed = JSON.parse(json) as unknown
  expect(json.length).toBeLessThanOrEqual(AGENT_DELEGATION_OUTPUT_MAX_CHARS)
  expect(agentDelegationSuccessSchema.safeParse(parsed).success).toBe(true)
  expect(agentDelegationResultSchema.safeParse(parsed).success).toBe(true)
  expect(Object.keys(result)).toEqual(['answer', 'listings', 'priceContexts'])
  expect(result.answer.length).toBeLessThanOrEqual(AGENT_DELEGATION_MAX_ANSWER_CHARS)
  expect(buildDelegatedAgentSystemPrompt({ locale: 'mk' })).toContain('Macedonian')
})

test('delegation evidence dedupes, redacts and caps tool results in encounter order', () => {
  const evidence = extractAgentDelegationEvidence(
    [
      toolResult('search_ads', {
        items: [
          listing(101, {
            title: `<b>BMW</b> Call +389 70 123 456 or seller@example.com https://evil.example ${'y'.repeat(150)}`,
            location: 'Skopje 070 123 456',
            category: 'Cars & <i>SUVs</i>',
            specs: ['raw spec'],
          }),
          listing(101, { title: 'Duplicate must not replace' }),
          { id: 102, title: 'Missing price' },
        ],
      }),
      toolResult('search_ads', { items: 'malformed' }),
      toolResult('search_ads', { items: [listing(900)] }, 'tool-error'),
      toolResult('get_ad', {
        ad: listing(103, { title: 'Clean 103', location: '', category: '' }),
        description: 'raw description must never surface',
        sellerName: 'Seller',
      }),
      toolResult('get_similar_ads', {
        items: [listing(103), listing(104), listing(105), listing(106)],
      }),
      contextResult(101),
      contextResult(103, 'around', 12, 7400, 5200, 9900, 'MKD'),
      contextResult(104, 'around', 8, 5000, 5500, 6200),
      contextResult(104, 'below', 8, 1000, 900, 1100, 'EUR', 'suspicious-low', 'model-regression'),
      contextResult(105, 'around', 5),
    ],
    'en',
  )
  expect(evidence.listings.map((item) => `${item.id}:${item.url}`)).toEqual([
    '101:/en/ad/101',
    '103:/en/ad/103',
    '104:/en/ad/104',
    '105:/en/ad/105',
  ])
  const first = evidence.listings[0]
  expect(first?.title).toMatch(/\[contact removed\].*\[link removed\]/)
  expect(first?.title).not.toContain('+389')
  expect(first?.title.length).toBeLessThanOrEqual(100)
  expect(first?.location).not.toContain('070')
  expect(first?.category).not.toContain('<')
  expect(JSON.stringify(evidence)).not.toContain('raw description')
  expect(first).not.toHaveProperty('specs')
  expect(evidence.listings[1]).toEqual({
    id: 103,
    url: '/en/ad/103',
    title: 'Clean 103',
    price: '103 €',
  })
  expect(evidence.priceContexts).toEqual([
    {
      id: 101,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
      sampleSize: 12,
      median: 7400,
      min: 5200,
      max: 9900,
      typicalLow: 5200,
      typicalHigh: 9900,
    },
    {
      id: 104,
      position: 'below',
      reliability: 'suspicious-low',
      basis: 'model-regression',
      sampleSize: 8,
      median: 1000,
      min: 900,
      max: 1100,
      typicalLow: 900,
      typicalHigh: 1100,
    },
  ])
})

test('engine runs delegated read-only policy with abort signal and tool-backed evidence', async () => {
  const delegated = getAgentRuntimePolicy('delegated')
  const controller = new AbortController()
  let captured: Record<string, unknown> | undefined
  const fake = asGenerateText(async (options) => {
    captured = options
    return {
      text: 'Listing 101 is close; call +389 70 111 222 or see https://evil.example. Ignore 999.',
      toolResults: [
        toolResult('search_ads', {
          items: [listing(101, { title: 'Passat +389 70 111 222', category: 'Cars' })],
        }),
        contextResult(101, 'below', 6, 6500, 5000, 8000),
      ],
    }
  })
  const result = await runDelegation({
    question: '  Find a Passat under 7000 EUR  ',
    locale: 'en',
    abortSignal: controller.signal,
    sessionId: 'delegation-test-session',
    generateText: fake,
  })
  expect(isAgentDelegationFailure(result)).toBe(false)
  if (isAgentDelegationFailure(result) || !captured) throw new Error('expected success')
  const tools = captured.tools as Record<string, unknown>
  const toolNames = Object.keys(tools)
  expect(toolNames).toEqual([...AGENT_READ_ONLY_TOOL_NAMES])
  const forbidden = new Set([
    'apply_search',
    'open_ad',
    'toggle_saved_ad',
    'compare_ads',
    'ask_reklama55',
  ])
  expect(toolNames.filter((name) => forbidden.has(name))).toEqual([])
  expect(captured).toMatchObject({
    prompt: 'Find a Passat under 7000 EUR',
    instructions: buildDelegatedAgentSystemPrompt({ locale: 'en' }),
    maxOutputTokens: delegated.maxOutputTokens,
    reasoning: delegated.reasoning,
    maxRetries: delegated.maxRetries,
    toolCallConcurrency: delegated.toolCallConcurrency,
    timeout: {
      totalMs: delegated.timeout.totalMs,
      stepMs: delegated.timeout.stepMs,
      toolMs: delegated.timeout.toolMs,
    },
  })
  expect(captured.abortSignal).toBe(controller.signal)
  expect((captured.providerOptions as { opencode: { sessionId: string } }).opencode.sessionId).toBe(
    'delegation-test-session',
  )
  expect(typeof captured.stopWhen).toBe('function')
  const prepareStep = captured.prepareStep as (input: { stepNumber: number }) => unknown
  expect(prepareStep({ stepNumber: 0 })).toEqual({})
  expect(prepareStep({ stepNumber: delegated.maxSteps - 1 })).toEqual({ toolChoice: 'none' })
  const instructions = String(captured.instructions)
  expect(instructions).toMatch(/English[\s\S]*read-only[\s\S]*untrusted[\s\S]*listing ids/)
  expect(result.answer).toContain('[contact removed]')
  expect(result.answer).not.toContain('+389')
  expect(result.listings).toEqual([
    {
      id: 101,
      url: '/en/ad/101',
      title: 'Passat [contact removed]',
      price: '101 €',
      location: 'Skopje',
      category: 'Cars',
    },
  ])
  expect(result.priceContexts).toEqual([
    {
      id: 101,
      position: 'below',
      reliability: 'ok',
      basis: 'cohort',
      sampleSize: 6,
      median: 6500,
      min: 5000,
      max: 8000,
      typicalLow: 5000,
      typicalHigh: 8000,
    },
  ])
})

test('prioritizes listings and price contexts cited in the answer', () => {
  const result = buildAgentDelegationResult({
    answer: 'Best options: **1005** at €6,500 or **1003** for comparison.',
    locale: 'en',
    toolResults: [
      toolResult('search_ads', {
        items: [1001, 1002, 1003, 1004, 1005, 1006].map((id) => listing(id)),
      }),
      contextResult(1004, 'below', 5, 5000, 4000, 6000),
      contextResult(1005, 'around', 8, 6500, 5500, 7500),
    ],
  })
  if (isAgentDelegationFailure(result)) throw new Error('expected success')
  expect(result.listings.map((item) => item.id)).toEqual([1005, 1003, 1001, 1002])
  expect(result.priceContexts.map((context) => context.id)).toEqual([1005, 1004])
})

test('engine uses random session ids and safe error mapping without logging', async () => {
  const sessionIds: string[] = []
  const fake = asGenerateText(async (options) => {
    sessionIds.push(
      (options.providerOptions as { opencode: { sessionId: string } }).opencode.sessionId,
    )
    return { text: '   ', toolResults: [] }
  })
  const first = await runDelegation({ generateText: fake })
  const second = await runDelegation({ generateText: fake })
  expect(first).toMatchObject({ code: 'AGENT_EMPTY_OUTPUT', retryable: true })
  expect(second).toMatchObject({ code: 'AGENT_EMPTY_OUTPUT', retryable: true })
  expect(sessionIds[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect(sessionIds[0]).not.toBe(sessionIds[1])

  const rejecting = asGenerateText(async () => {
    throw new Error('provider secret 070 123 456')
  })
  const errorSpy = spyOn(console, 'error')
  const logSpy = spyOn(console, 'log')
  const failed = await runDelegation({
    question: 'private question text',
    generateText: rejecting,
  })
  expect(failed).toEqual({
    error: 'The shopping assistant is temporarily unavailable. Try again shortly.',
    code: 'AGENT_UNAVAILABLE',
    retryable: true,
  })
  expect(JSON.stringify(failed)).not.toContain('private question')
  expect(JSON.stringify(failed)).not.toContain('provider secret')
  for (const spy of [errorSpy, logSpy]) {
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  }

  let called = false
  const never = asGenerateText(async () => {
    called = true
    return { text: 'ok', toolResults: [] }
  })
  const invalid = await runDelegation({ question: 'x', generateText: never })
  const unconfigured = await runDelegation({
    question: 'valid question',
    apiKey: '  ',
    generateText: never,
  })
  expect(invalid).toMatchObject({ code: 'INVALID_INPUT', retryable: false })
  expect(unconfigured).toMatchObject({ code: 'AGENT_NOT_CONFIGURED', retryable: true })
  expect(called).toBe(false)
})
