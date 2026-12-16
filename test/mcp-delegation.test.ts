import { describe, expect, test } from 'bun:test'

import {
  AGENT_DELEGATION_OUTPUT_MAX_CHARS,
  createAgentDelegationError,
  type AgentDelegationResult,
  type AgentDelegationSuccess,
} from '#/lib/agent/delegation'
import type { RunAgentDelegationOptions } from '#/server/agent/delegation.server'
import { handleMcpPost, type McpDelegationRunner, type McpEnv } from '#/server/api/mcp'

interface McpResponse {
  result?: {
    content?: Array<{ type: string; text: string }>
    structuredContent?: Record<string, unknown>
    isError?: boolean
  }
}

const ENABLED: McpEnv = { MCP_ASK_ENABLED: 'true' }

function enabledEnv(overrides: McpEnv = {}): McpEnv {
  return { ...ENABLED, ...overrides }
}

interface McpErrorResponse {
  result?: unknown
  error?: { code: number; message: string }
}

async function callAsk(
  args: Record<string, unknown>,
  env: McpEnv | undefined,
  runDelegation: McpDelegationRunner,
  options: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<{ body: McpResponse; text: string; payload: Record<string, unknown> }> {
  const response = await handleMcpPost(
    new Request('https://reklama55.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'ask_reklama55', arguments: args },
      }),
      signal: options.signal,
    }),
    env,
    { runDelegation },
  )
  expect(response.status).toBe(200)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads the known MCP response shape
  const body = (await response.json()) as McpResponse
  const text = body.result?.content?.[0]?.text ?? ''
  expect(text.length).toBeLessThanOrEqual(AGENT_DELEGATION_OUTPUT_MAX_CHARS)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads the tool's JSON text
  const payload = JSON.parse(text) as Record<string, unknown>
  if (body.result?.isError) expect(body.result.structuredContent).toBeUndefined()
  else expect(body.result?.structuredContent).toEqual(payload)
  return { body, text, payload }
}

const success: AgentDelegationSuccess = {
  answer: 'Најдов Passat во Скопје.',
  listings: [
    {
      id: 101,
      url: '/mk/ad/101',
      title: 'VW Passat',
      price: '9000 EUR',
      location: 'Skopje',
      category: 'Cars',
    },
  ],
  priceContexts: [
    {
      id: 101,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
      sampleSize: 8,
      median: 8500,
      min: 7000,
      max: 9900,
      typicalLow: 7000,
      typicalHigh: 9900,
    },
  ],
}
function recordingRunner(
  calls: RunAgentDelegationOptions[],
  result: AgentDelegationResult = success,
): McpDelegationRunner {
  return async (options) => {
    calls.push(options)
    return result
  }
}

describe('MCP ask_reklama55 delegation', () => {
  test('is not registered or callable unless MCP_ASK_ENABLED opts in', async () => {
    const calls: RunAgentDelegationOptions[] = []
    for (const env of [
      undefined,
      {},
      { MCP_ASK_ENABLED: 'false' },
      { MCP_ASK_ENABLED: '0' },
      { MCP_ASK_ENABLED: 'yes' },
      { OPENCODE_API_KEY: 'test-key' },
    ] satisfies Array<McpEnv | undefined>) {
      const response = await handleMcpPost(
        new Request('https://reklama55.test/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'ask_reklama55', arguments: { question: 'Find a car' } },
          }),
        }),
        env,
        { runDelegation: recordingRunner(calls) },
      )
      expect(response.status).toBe(200)
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test reads JSON-RPC error shape
      const body = (await response.json()) as McpErrorResponse
      expect(body.error?.code).toBe(-32602)
      expect(body.result).toBeUndefined()
    }
    expect(calls).toEqual([])
  })

  test('validates input before invoking the delegation runner', async () => {
    const calls: RunAgentDelegationOptions[] = []
    for (const args of [
      { question: 'x' },
      { question: 'ok', locale: 'de' },
      { question: 'ok', extra: true },
      {},
    ]) {
      const result = await callAsk(
        args,
        enabledEnv({ OPENCODE_API_KEY: 'test-key' }),
        recordingRunner(calls),
      )
      expect(result.body.result?.isError).toBe(true)
      expect(result.payload.code).toBe('INVALID_INPUT')
    }
    expect(calls).toEqual([])
  })
  test('returns bounded success and forwards trimmed input, locale, key and signal', async () => {
    const calls: RunAgentDelegationOptions[] = []
    const controller = new AbortController()
    const result = await callAsk(
      { question: '  Каде е Passat?  ', locale: 'en' },
      enabledEnv({ OPENCODE_API_KEY: '  test-key  ' }),
      recordingRunner(calls),
      { signal: controller.signal },
    )
    expect(result.body.result?.isError).toBeUndefined()
    expect(result.body.result?.structuredContent).toEqual(success)
    expect(result.payload).toEqual(success)
    expect(result.text).toBe(JSON.stringify(success))
    expect(calls[0]).toMatchObject({ question: 'Каде е Passat?', locale: 'en', apiKey: 'test-key' })
    expect(calls[0]?.abortSignal).toBe(controller.signal)
  })
  test('maps delegation failures and thrown errors to safe bounded results', async () => {
    const unavailable = createAgentDelegationError('AGENT_UNAVAILABLE')
    const failed = await callAsk(
      { question: 'Find a car' },
      enabledEnv({ OPENCODE_API_KEY: 'test-key' }),
      async () => unavailable,
    )
    expect(failed.body.result?.isError).toBe(true)
    expect(failed.payload).toEqual(unavailable)
    expect(failed.body.result?.structuredContent).toBeUndefined()
    const thrown = await callAsk(
      { question: 'Find a car' },
      enabledEnv({ OPENCODE_API_KEY: 'test-key' }),
      async () => {
        throw new Error('raw provider secret 070 123 456')
      },
    )
    expect(thrown.payload.code).toBe('AGENT_UNAVAILABLE')
    expect(thrown.text).not.toContain('provider')
    expect(thrown.text).not.toContain('070 123 456')
  })
  test('blocks disabled, unconfigured and rate-limited calls without invoking the runner', async () => {
    const calls: RunAgentDelegationOptions[] = []
    const runner = recordingRunner(calls, createAgentDelegationError('AGENT_UNAVAILABLE'))
    for (const AGENT_ENABLED of ['false', '0']) {
      const disabled = await callAsk(
        { question: 'Find a car' },
        enabledEnv({ OPENCODE_API_KEY: 'test-key', AGENT_ENABLED }),
        runner,
      )
      expect(disabled.payload).toMatchObject({ code: 'AGENT_DISABLED', retryable: true })
    }
    const unconfigured = await callAsk({ question: 'Find a car' }, enabledEnv(), runner)
    expect(unconfigured.payload).toMatchObject({ code: 'AGENT_NOT_CONFIGURED', retryable: true })
    const keys: string[] = []
    const env: McpEnv = enabledEnv({
      OPENCODE_API_KEY: 'test-key',
      AGENT_RATE_LIMITER: {
        limit: async ({ key }) => {
          keys.push(key)
          return { success: false }
        },
      },
    })
    const limited = await callAsk({ question: 'Find a car' }, env, runner, {
      headers: { 'cf-connecting-ip': '203.0.113.5' },
    })
    expect(limited.payload).toMatchObject({ code: 'RATE_LIMITED', retryable: true })
    expect(keys).toEqual(['agent:delegation:203.0.113.5'])
    expect(calls).toEqual([])
  })
})
