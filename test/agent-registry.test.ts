import { afterEach, describe, expect, test } from 'bun:test'

import { render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { WebMCP } from 'webmcp-types'
import { z } from 'zod'

import { defineTool, jsonSchemaFromZod, toWebMcpOptions } from '#/lib/agent/define-tool'
import {
  OUTPUT_BUDGET,
  ToolError,
  assertOutputBudget,
  clampList,
  fitOutputBudget,
  isToolError,
  measureOutput,
  toErrorResult,
  toolError,
  truncateText,
} from '#/lib/agent/format'
import { useAgentTool, useToolsReady } from '#/lib/agent/use-agent-tool'
import {
  executeWebMcpTool,
  getModelContext,
  isWebMcpSupported,
  listWebMcpTools,
  onToolChange,
  registerToolsReady,
} from '#/lib/agent/webmcp-env'

interface RegisterCall {
  tool: WebMCP.ModelContextTool
  options: WebMCP.ModelContextRegisterToolOptions | undefined
}

interface ExecuteCall {
  tool: WebMCP.Tool
  args: object | undefined
  options: WebMCP.ModelContextExecuteToolOptions | undefined
}

function fakeTool(name: string): WebMCP.Tool {
  return {
    name,
    title: '',
    description: 'Test tool',
    inputSchema: null,
    outputSchema: null,
    source: null,
    origin: 'https://reklama55.test',
    annotations: null,
  }
}

function installFakeModelContext(initialTools: WebMCP.Tool[] = []) {
  const calls: RegisterCall[] = []
  const waitPromises: Promise<unknown>[] = []
  const executeCalls: ExecuteCall[] = []
  const tools = [...initialTools]
  const listeners = new Set<() => void>()

  const context = {
    registerTool: (
      tool: WebMCP.ModelContextTool,
      options?: WebMCP.ModelContextRegisterToolOptions,
    ) => {
      calls.push({ tool, options })
      return Promise.resolve()
    },
    waitForToolsUntil: (promise: Promise<unknown>) => {
      waitPromises.push(promise)
    },
    getTools: async () => tools,
    executeTool: async (
      tool: WebMCP.Tool,
      inputObject?: object,
      options?: WebMCP.ModelContextExecuteToolOptions,
    ) => {
      executeCalls.push({ tool, args: inputObject, options })
      return 'result-text'
    },
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'toolchange') listeners.add(listener)
    },
    removeEventListener: (type: string, listener: () => void) => {
      if (type === 'toolchange') listeners.delete(listener)
    },
  }

  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    writable: true,
    value: context,
  })

  return {
    calls,
    waitPromises,
    executeCalls,
    dispatchToolChange: () => {
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
  }
}

function firstRegistration(fake: ReturnType<typeof installFakeModelContext>): RegisterCall {
  const call = fake.calls[0]
  if (!call) throw new Error('Expected the tool to be registered')
  return call
}

interface ToolResponse {
  content: { text?: string }[]
  isError?: boolean
}

function isToolResponse(value: unknown): value is ToolResponse {
  if (typeof value !== 'object' || value === null || !('content' in value)) return false
  return Array.isArray(value.content)
}

const originalModelContext = Object.getOwnPropertyDescriptor(document, 'modelContext')

afterEach(() => {
  if (originalModelContext) {
    Object.defineProperty(document, 'modelContext', originalModelContext)
  } else {
    Reflect.deleteProperty(document, 'modelContext')
  }
})

const searchInput = z.object({
  query: z.string().describe('Search keywords as the user said them'),
  page: z.number().int().optional().describe('Page number starting at 1'),
  kind: z.enum(['all', 'saved']).optional().describe('Which results to include'),
  tags: z.array(z.string()).optional().describe('Optional tags to match'),
})

const searchTool = defineTool({
  name: 'search_sample',
  description:
    'Finds sample listings matching a query. Use when the user wants to browse or narrow sample results.',
  input: searchInput,
  output: z.object({
    total: z.number().int().describe('Total matching results'),
    items: z.array(z.object({ id: z.string(), title: z.string() })),
  }),
  annotations: { readOnlyHint: true, untrustedContentHint: true },
  execute: ({ query, page = 1, kind = 'all', tags = [] }, { signal }) => ({
    total: signal.aborted ? 0 : tags.length + 1,
    items: [{ id: `${kind}-${page}`, title: query }],
  }),
})

const echoTool = defineTool({
  name: 'echo_sample',
  description:
    'Echoes a sample message back. Use in tests to verify registration and execution behavior.',
  input: z.object({
    message: z.string().describe('Text to echo back'),
    fail: z.boolean().optional().describe('When true, fail with an actionable error'),
  }),
  annotations: { readOnlyHint: true },
  execute: ({ message, fail }, { signal }) => {
    if (fail) {
      throw toolError(
        `Could not echo "${message}". Retry with different text.`,
        'ECHO_FAILED',
        true,
      )
    }
    return { message, aborted: signal.aborted }
  },
})

const statusTool = defineTool({
  name: 'status_sample',
  description:
    'Returns the sample page status. Use when the user asks whether the sample page is ready.',
  execute: (_args, { signal }) => ({ ready: !signal.aborted }),
})

interface ToolHarnessProps {
  tool: Parameters<typeof useAgentTool>[0]
  enabled?: boolean
  onError?: (error: unknown) => void
  ready?: Promise<unknown>
}

function ToolHarness({ tool, enabled, onError, ready }: ToolHarnessProps) {
  const state = useAgentTool(tool, { enabled, onError })
  useToolsReady(ready)
  return createElement(
    'div',
    { 'data-testid': 'tool-state' },
    `${state.supported}|${state.registered}|${state.error ? state.error.message : 'none'}`,
  )
}

describe('defineTool schemas and budgets', () => {
  test('generates clean input and output JSON schemas from Zod', () => {
    const inputSchema = searchTool.inputSchema
    expect(inputSchema).toBeDefined()
    expect(inputSchema?.type).toBe('object')
    expect(inputSchema?.$schema).toBeUndefined()
    expect(inputSchema?.$id).toBeUndefined()

    expect(inputSchema?.properties).toMatchObject({
      query: {
        type: 'string',
        description: 'Search keywords as the user said them',
      },
      page: {
        type: 'integer',
        description: 'Page number starting at 1',
      },
      kind: {
        type: 'string',
        enum: ['all', 'saved'],
        description: 'Which results to include',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional tags to match',
      },
    })
    expect(inputSchema?.required).toEqual(['query'])
    expect(JSON.stringify(inputSchema)).not.toContain('$schema')
    expect(JSON.stringify(inputSchema)).not.toContain('$id')

    const outputSchema = searchTool.outputSchema
    expect(outputSchema?.type).toBe('object')
    expect(outputSchema?.$schema).toBeUndefined()
    expect(outputSchema?.properties).toMatchObject({
      total: {
        type: 'integer',
        description: 'Total matching results',
      },
      items: { type: 'array' },
    })
    expect(outputSchema?.required).toEqual(['total', 'items'])
    expect(JSON.stringify(outputSchema)).not.toContain('$schema')
  })

  test('keeps record additionalProperties in jsonSchemaFromZod', () => {
    const schema = jsonSchemaFromZod(
      z.object({ filters: z.record(z.string(), z.string()).describe('Filter values') }),
    )
    expect(schema.type).toBe('object')
    expect(schema.$schema).toBeUndefined()
    expect(schema.properties).toMatchObject({
      filters: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Filter values',
      },
    })
  })

  test('enforces naming, description, and parameter budgets at definition time', () => {
    const base = {
      description: 'Valid description stating what the tool does and when to use it.',
      execute: () => 'ok',
    }

    expect(() => defineTool({ ...base, name: `a${'b'.repeat(30)}` })).toThrow(/30/)
    expect(() => defineTool({ ...base, name: 'Bad-Name' })).toThrow(/lowercase/)
    expect(() => defineTool({ ...base, name: '' })).toThrow(/required/)
    expect(() => defineTool({ ...base, name: 'long_desc', description: 'd'.repeat(501) })).toThrow(
      /500/,
    )
    expect(() => defineTool({ ...base, name: 'empty_desc', description: '   ' })).toThrow(
      /non-empty/,
    )

    const longParamName = 'p'.repeat(31)
    expect(() =>
      defineTool({
        ...base,
        name: 'long_param',
        input: z.object({ [longParamName]: z.string().describe('Short description') }),
      }),
    ).toThrow(/parameter.*30/)

    expect(() =>
      defineTool({
        ...base,
        name: 'long_param_desc',
        input: z.object({ query: z.string().describe('d'.repeat(151)) }),
      }),
    ).toThrow(/parameter "query" description.*150/)

    expect(() =>
      defineTool({
        ...base,
        name: 'nested_param_desc',
        input: z.object({
          nested: z
            .object({ inner: z.string().describe('x'.repeat(151)) })
            .describe('Nested values'),
        }),
      }),
    ).toThrow(/parameter "nested\.inner" description.*150/)
  })

  test('annotations are strictly opt-in and never accept false', () => {
    const base = {
      name: 'annotated',
      description: 'Checks annotation handling. Use when testing annotation opt-in behavior.',
      execute: () => 'ok',
    }

    expect(searchTool.annotations).toEqual({ readOnlyHint: true, untrustedContentHint: true })
    expect(statusTool.annotations).toBeUndefined()

    expect(() =>
      defineTool({
        ...base,
        // @ts-expect-error annotations are strictly opt-in; false is never allowed
        annotations: { readOnlyHint: false },
      }),
    ).toThrow(/opt-in|must be true/)

    expect(() =>
      defineTool({
        ...base,
        annotations: { readOnlyHint: true, consequentialHint: true },
      }),
    ).toThrow(/both readOnlyHint and consequentialHint/)

    expect(() =>
      defineTool({
        ...base,
        // @ts-expect-error only the documented hints are allowed
        annotations: { debugging: true },
      }),
    ).toThrow(/unknown annotation/)
  })

  test('tool definitions expose stable schema and option references', () => {
    const options = toWebMcpOptions(searchTool)
    expect(options.inputSchema).toBe(searchTool.inputSchema)
    expect(options.outputSchema).toBe(searchTool.outputSchema)
    expect(options.annotations).toBe(searchTool.annotations)
    expect(options.name).toBe('search_sample')
    expect(JSON.stringify(searchTool.inputSchema)).toBe(
      JSON.stringify(jsonSchemaFromZod(searchInput, { io: 'input' })),
    )

    const noInputOptions = toWebMcpOptions(statusTool, { enabled: false, pending: true })
    expect('inputSchema' in noInputOptions).toBe(false)
    expect('outputSchema' in noInputOptions).toBe(false)
    expect('annotations' in noInputOptions).toBe(false)
    expect(noInputOptions.enabled).toBe(false)
    expect(noInputOptions.pending).toBe(true)
  })
})

describe('defineTool execution and errors', () => {
  test('executes with parsed, typed input and defaults', async () => {
    const { signal } = new AbortController()
    const result = await searchTool.execute({ query: 'kola', tags: ['bmw'] }, { signal })
    expect(result).toEqual({ total: 2, items: [{ id: 'all-1', title: 'kola' }] })
  })

  test('forwards the host AbortSignal to execute', async () => {
    const seen: { signal?: AbortSignal } = {}
    const signalTool = defineTool({
      name: 'signal_sample',
      description: 'Records the execution signal. Use only in tests of signal forwarding.',
      input: z.object({ value: z.string().describe('Value to return') }),
      execute: ({ value }, { signal }) => {
        seen.signal = signal
        return value
      },
    })
    const controller = new AbortController()
    expect(await signalTool.execute({ value: 'ok' }, { signal: controller.signal })).toBe('ok')
    expect(seen.signal).toBe(controller.signal)
    controller.abort()
    expect(seen.signal?.aborted).toBe(true)
  })

  test('rejects invalid input with an actionable ToolError', async () => {
    const { signal } = new AbortController()
    let caught: unknown
    try {
      await searchTool.execute({ query: 42 }, { signal })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ToolError)
    if (!isToolError(caught)) throw new Error('Expected an invalid input ToolError')
    expect(caught.code).toBe('INVALID_INPUT')
    expect(caught.retryable).toBe(false)
    expect(caught.message).toContain('Invalid input for search_sample')
    expect(caught.message).toContain('query')
    expect(caught.message).toContain('string')

    let missing: unknown
    try {
      await searchTool.execute(undefined, { signal })
    } catch (caughtQuery) {
      missing = caughtQuery
    }
    expect(missing).toBeInstanceOf(ToolError)
    if (!isToolError(missing)) throw new Error('Expected a missing input ToolError')
    expect(missing.message).toContain('query')
  })

  test('supports tools without an input schema', async () => {
    expect(statusTool.inputSchema).toBeUndefined()
    const { signal } = new AbortController()
    expect(await statusTool.execute(undefined, { signal })).toEqual({ ready: true })
    expect(await statusTool.execute({ ignored: true }, { signal })).toEqual({ ready: true })
    expect(statusTool.parseInput({ junk: 1 })).toEqual({})
  })

  test('ToolError and budget helpers behave deterministically', () => {
    const error = toolError('Service unavailable (503).', 'SERVICE_UNAVAILABLE', true)
    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(ToolError)
    expect(error.name).toBe('ToolError')
    expect(error.code).toBe('SERVICE_UNAVAILABLE')
    expect(error.retryable).toBe(true)
    expect(toErrorResult(error)).toEqual({
      error: 'Service unavailable (503).',
      code: 'SERVICE_UNAVAILABLE',
      retryable: true,
    })
    expect(toErrorResult(new Error('Boom'))).toEqual({
      error: 'Boom',
      code: 'TOOL_ERROR',
      retryable: false,
    })
    expect(toErrorResult('plain')).toEqual({
      error: 'plain',
      code: 'TOOL_ERROR',
      retryable: false,
    })

    expect(measureOutput({ a: 'b' })).toBe(9)
    expect(measureOutput(undefined)).toBe(0)
    expect(truncateText('abcdefghij', 5)).toBe('abcd…')
    expect(truncateText('abc', 5)).toBe('abc')
    expect(truncateText('abcdefghij', 1)).toBe('…')
    expect(truncateText('abc', 0)).toBe('')
    expect(clampList([1, 2, 3], 2)).toEqual([1, 2])
    expect(clampList([1], 5)).toEqual([1])
    expect(clampList([1, 2], 0)).toEqual([])

    const small = { a: 1 }
    const big = { text: 'x'.repeat(OUTPUT_BUDGET) }
    expect(measureOutput(big)).toBeGreaterThan(OUTPUT_BUDGET)
    expect(() => assertOutputBudget(small)).not.toThrow()
    expect(() => assertOutputBudget(big, 'Sample output')).toThrow(/Sample output.*limit/)

    let budgetError: unknown
    try {
      assertOutputBudget(big)
    } catch (caught) {
      budgetError = caught
    }
    expect(budgetError).toBeInstanceOf(ToolError)
    if (!isToolError(budgetError)) throw new Error('Expected an output budget ToolError')
    expect(budgetError.code).toBe('OUTPUT_BUDGET_EXCEEDED')

    expect(fitOutputBudget(small)).toBe(small)
    const fitted = fitOutputBudget(big, (_serialized, limit) => 'x'.repeat(limit + 50))
    expect(typeof fitted).toBe('string')
    if (typeof fitted === 'string') {
      expect(fitted.length).toBeLessThanOrEqual(OUTPUT_BUDGET)
      expect(fitted.endsWith('…')).toBe(true)
    }
  })
})

describe('useAgentTool integration', () => {
  test('registers through useWebMCP, executes captured tool, and aborts on unmount', async () => {
    const fake = installFakeModelContext()
    const view = render(createElement(ToolHarness, { tool: searchTool }))

    await waitFor(() => expect(fake.calls.length).toBe(1))
    const call = firstRegistration(fake)
    expect(call.tool.name).toBe('search_sample')
    expect(call.tool.description).toBe(searchTool.description)
    expect(call.tool.inputSchema).toEqual(searchTool.inputSchema)
    expect(call.tool.outputSchema).toEqual(searchTool.outputSchema)
    expect(call.tool.annotations).toEqual({ readOnlyHint: true, untrustedContentHint: true })
    expect(call.options?.signal).toBeInstanceOf(AbortSignal)
    expect(fake.waitPromises.length).toBeGreaterThanOrEqual(1)

    await waitFor(() => {
      expect(screen.getByTestId('tool-state').textContent).toBe('true|true|none')
    })

    const execution = new AbortController()
    const result = await call.tool.execute(
      { query: 'kola', tags: ['bmw'] },
      { signal: execution.signal },
    )
    expect(result).toEqual({ total: 2, items: [{ id: 'all-1', title: 'kola' }] })

    const capturedSignal = call.options?.signal
    expect(capturedSignal?.aborted).toBe(false)
    view.unmount()
    expect(capturedSignal?.aborted).toBe(true)
  })

  test('maps thrown and invalid input errors to isError results and calls onError', async () => {
    const fake = installFakeModelContext()
    const errors: unknown[] = []
    render(
      createElement(ToolHarness, {
        tool: echoTool,
        onError: (error: unknown) => errors.push(error),
      }),
    )

    await waitFor(() => expect(fake.calls.length).toBe(1))
    const tool = firstRegistration(fake).tool
    const { signal } = new AbortController()

    const failed = await tool.execute({ message: 'hi', fail: true }, { signal })
    expect(isToolResponse(failed)).toBe(true)
    if (!isToolResponse(failed)) throw new Error('Expected a tool response')
    expect(failed.isError).toBe(true)
    expect(failed.content[0]?.text).toBe('Could not echo "hi". Retry with different text.')
    expect(errors.length).toBe(1)
    const firstError = errors[0]
    expect(firstError).toBeInstanceOf(Error)
    if (firstError instanceof Error) expect(firstError.message).toContain('Could not echo')

    const invalid = await tool.execute({ message: 123 }, { signal })
    expect(isToolResponse(invalid)).toBe(true)
    if (!isToolResponse(invalid)) throw new Error('Expected a tool response')
    expect(invalid.isError).toBe(true)
    expect(invalid.content[0]?.text).toContain('Invalid input for echo_sample')
    expect(errors.length).toBe(2)
  })

  test('rethrows errors when the tool declares an outputSchema', async () => {
    const fake = installFakeModelContext()
    render(createElement(ToolHarness, { tool: searchTool }))
    await waitFor(() => expect(fake.calls.length).toBe(1))
    const tool = firstRegistration(fake).tool
    const { signal } = new AbortController()

    let caught: unknown
    try {
      await tool.execute({ query: 42 }, { signal })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ToolError)
    if (!isToolError(caught)) throw new Error('Expected an invalid input ToolError')
    expect(caught.message).toContain('Invalid input for search_sample')
  })

  test('skips registration when disabled', async () => {
    const fake = installFakeModelContext()
    render(createElement(ToolHarness, { tool: echoTool, enabled: false }))
    await waitFor(() => {
      expect(screen.getByTestId('tool-state').textContent).toBe('true|false|none')
    })
    expect(fake.calls.length).toBe(0)
  })

  test('reports unsupported without document.modelContext and does not crash', () => {
    expect(isWebMcpSupported()).toBe(false)
    expect(getModelContext()).toBeNull()
    const view = render(createElement(ToolHarness, { tool: echoTool }))
    expect(screen.getByTestId('tool-state').textContent).toBe('false|false|none')
    view.unmount()
  })

  test('useToolsReady announces its promise to waitForToolsUntil', async () => {
    const fake = installFakeModelContext()
    const ready = Promise.resolve('route data')
    const view = render(createElement(ToolHarness, { tool: statusTool, ready }))
    await waitFor(() => expect(fake.waitPromises).toContain(ready))
    expect(fake.waitPromises.filter((promise) => promise === ready).length).toBe(1)
    await waitFor(() => expect(fake.calls.length).toBe(1))
    view.unmount()
  })
})

describe('webmcp-env helpers', () => {
  test('are SSR/unsupported-safe', async () => {
    expect(isWebMcpSupported()).toBe(false)
    expect(getModelContext()).toBeNull()
    expect(await listWebMcpTools()).toEqual([])
    expect(() => registerToolsReady(Promise.resolve())).not.toThrow()
    const unsubscribe = onToolChange(() => {})
    expect(() => unsubscribe()).not.toThrow()

    let caught: unknown
    try {
      await executeWebMcpTool('echo_sample')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ToolError)
    if (!isToolError(caught)) throw new Error('Expected an unsupported ToolError')
    expect(caught.code).toBe('WEBMCP_UNSUPPORTED')
  })

  test('list, execute by name, announce readiness, and listen for changes', async () => {
    const echoEntry = fakeTool('echo_sample')
    const fake = installFakeModelContext([echoEntry])
    expect(isWebMcpSupported()).toBe(true)
    expect(getModelContext()).not.toBeNull()
    expect(await listWebMcpTools()).toEqual([echoEntry])

    const controller = new AbortController()
    const result = await executeWebMcpTool(
      'echo_sample',
      { message: 'hi' },
      { signal: controller.signal },
    )
    expect(result).toBe('result-text')
    expect(fake.executeCalls.length).toBe(1)
    expect(fake.executeCalls[0]?.tool).toBe(echoEntry)
    expect(fake.executeCalls[0]?.args).toEqual({ message: 'hi' })
    expect(fake.executeCalls[0]?.options?.signal).toBe(controller.signal)

    await executeWebMcpTool(echoEntry)
    expect(fake.executeCalls.length).toBe(2)

    let missing: unknown
    try {
      await executeWebMcpTool('missing_tool')
    } catch (error) {
      missing = error
    }
    expect(missing).toBeInstanceOf(ToolError)
    if (!isToolError(missing)) throw new Error('Expected a missing tool ToolError')
    expect(missing.code).toBe('TOOL_NOT_FOUND')

    const ready = Promise.resolve('ready')
    registerToolsReady(ready)
    expect(fake.waitPromises).toContain(ready)

    const failed = Promise.reject(new Error('load failed'))
    registerToolsReady(failed)
    await failed.catch(() => {})
    expect(fake.waitPromises).toContain(failed)

    let changes = 0
    const unsubscribe = onToolChange(() => {
      changes += 1
    })
    expect(fake.listenerCount()).toBe(1)
    fake.dispatchToolChange()
    expect(changes).toBe(1)
    unsubscribe()
    expect(fake.listenerCount()).toBe(0)
    fake.dispatchToolChange()
    expect(changes).toBe(1)
  })
})
