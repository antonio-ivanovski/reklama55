import { afterEach, describe, expect, test } from 'bun:test'

import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { WebMCP } from 'webmcp-types'

import { AgentPage } from '#/features/agent/AgentPage'

const searchTool: WebMCP.Tool = {
  name: 'search_listings',
  title: 'Search listings',
  description: 'Searches listings and shows them in the visible results list.',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string', description: 'Search terms' } },
    required: ['query'],
  },
  outputSchema: {
    type: 'object',
    properties: { count: { type: 'integer' } },
    required: ['count'],
  },
  source: null,
  origin: 'https://reklama55.test',
  annotations: { readOnlyHint: true, untrustedContentHint: true },
}

const saveTool: WebMCP.Tool = {
  name: 'save_listing',
  title: 'Save listing',
  description: 'Saves a listing to the local saved list.',
  inputSchema: null,
  outputSchema: null,
  source: null,
  origin: 'https://reklama55.test',
  annotations: { consequentialHint: true },
}

interface ExecuteCall {
  tool: WebMCP.Tool
  args: object | undefined
  signal: AbortSignal | undefined
}

function installMockModelContext(initialTools: WebMCP.Tool[]) {
  let tools = [...initialTools]
  let executeResult: unknown = JSON.stringify({ count: 3, items: [] })
  let executeError: unknown = null
  const calls: ExecuteCall[] = []
  const listeners = new Map<string, Set<(event: Event) => void>>()

  const mc = {
    getTools: async () => tools,
    executeTool: async (
      tool: WebMCP.Tool,
      args?: object,
      options?: { signal?: AbortSignal },
    ): Promise<string> => {
      calls.push({ tool, args, signal: options?.signal })
      if (executeError) throw executeError
      if (typeof executeResult === 'string') return executeResult
      return JSON.stringify(executeResult)
    },
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      const set = listeners.get(type) ?? new Set<(event: Event) => void>()
      if (typeof listener === 'function') {
        set.add(listener)
      } else {
        set.add((event) => listener.handleEvent(event))
      }
      listeners.set(type, set)
    },
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
      const set = listeners.get(type)
      if (!set) return
      if (typeof listener === 'function') {
        set.delete(listener)
      }
    },
  }

  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    writable: true,
    value: mc,
  })

  return {
    calls,
    mc,
    setTools(next: WebMCP.Tool[]) {
      tools = [...next]
    },
    setExecuteResult(next: unknown) {
      executeResult = next
    },
    setExecuteError(next: unknown) {
      executeError = next
    },
    triggerToolChange() {
      for (const listener of listeners.get('toolchange') ?? []) {
        listener(new Event('toolchange'))
      }
    },
  }
}

afterEach(() => {
  Reflect.deleteProperty(document, 'modelContext')
})

describe('AgentPage', () => {
  test('lists registered tools with annotations and schemas', async () => {
    installMockModelContext([searchTool, saveTool])
    render(<AgentPage locale="mk" />)

    expect(await screen.findByText('Search listings')).toBeTruthy()
    expect(screen.getByText('Save listing')).toBeTruthy()
    expect(screen.getByText(searchTool.description)).toBeTruthy()
    expect(screen.getByText(/WebMCP активен · 2 алатки/)).toBeTruthy()

    expect(screen.getByText('Само чита')).toBeTruthy()
    expect(screen.getByText('Несигурна содржина')).toBeTruthy()
    expect(screen.getByText('Последична акција')).toBeTruthy()

    // First tool's schemas are open by default.
    expect(screen.getByText(/"query": \{/)).toBeTruthy()
    expect(screen.getByText(/"count": \{/)).toBeTruthy()

    // Second tool has no schemas; expanding it reveals the empty notices.
    const secondCard = screen.getAllByRole('article')[1]
    if (!secondCard) throw new Error('Expected a second tool card')
    const user = userEvent.setup()
    await user.click(within(secondCard).getByRole('button', { name: /Прикажи шеми/ }))
    expect(screen.getByText('Нема дефинирана влезна шема.')).toBeTruthy()
    expect(screen.getByText('Нема дефинирана излезна шема.')).toBeTruthy()
  })

  test('executes a tool with parsed JSON arguments and shows the result', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool, saveTool])
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const cards = screen.getAllByRole('article')
    const firstCard = cards[0]
    if (!firstCard) throw new Error('Expected a tool card')
    const textarea = within(firstCard).getByLabelText('JSON аргументи')

    fireEvent.change(textarea, { target: { value: '{"query":"bmw"}' } })
    await user.click(within(firstCard).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(firstCard).findByText('Успешно извршување')).toBeTruthy()
    expect(mock.calls).toHaveLength(1)
    expect(mock.calls[0]?.tool.name).toBe('search_listings')
    expect(mock.calls[0]?.args).toEqual({ query: 'bmw' })
    expect(mock.calls[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(within(firstCard).getByText(/"count": 3/)).toBeTruthy()
  })

  test('treats MCP isError content envelopes as failed executions', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool])
    mock.setExecuteResult(
      JSON.stringify({
        content: [{ type: 'text', text: 'Listing not found' }],
        isError: true,
      }),
    )
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const card = screen.getByRole('article')
    await user.click(within(card).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(card).findByText('Извршувањето не успеа')).toBeTruthy()
    expect(within(card).getByText('Listing not found')).toBeTruthy()
    expect(within(card).queryByText('Успешно извршување')).toBeNull()
  })

  test('treats structured error envelopes as failed executions', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool])
    mock.setExecuteResult({ error: 'Listing not found', code: 'NOT_FOUND', retryable: false })
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const card = screen.getByRole('article')
    await user.click(within(card).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(card).findByText('Извршувањето не успеа')).toBeTruthy()
    expect(within(card).getByText('Listing not found')).toBeTruthy()
    expect(within(card).queryByText('Успешно извршување')).toBeNull()
  })

  test('shows successful MCP content envelopes as successful results', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool])
    mock.setExecuteResult(
      JSON.stringify({
        content: [{ type: 'text', text: JSON.stringify({ count: 2 }) }],
        isError: false,
      }),
    )
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const card = screen.getByRole('article')
    await user.click(within(card).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(card).findByText('Успешно извршување')).toBeTruthy()
    expect(within(card).getByText(/"count": 2/)).toBeTruthy()
  })

  test('detects a late-injected document.modelContext from the retry button', async () => {
    const user = userEvent.setup()
    Reflect.deleteProperty(document, 'modelContext')
    render(<AgentPage locale="mk" />)

    expect(await screen.findByText('WebMCP не е достапен во овој прелистувач')).toBeTruthy()
    const retry = screen.getByRole<HTMLButtonElement>('button', { name: 'Провери повторно' })
    expect(retry.disabled).toBe(false)

    installMockModelContext([searchTool])
    await user.click(retry)
    expect(await screen.findByText('Search listings')).toBeTruthy()
    expect(screen.getByText(/WebMCP активен · 1 алатка/)).toBeTruthy()
  })

  test('rejects invalid JSON without calling executeTool', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool])
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const card = screen.getByRole('article')
    const textarea = within(card).getByLabelText('JSON аргументи')

    fireEvent.change(textarea, { target: { value: '{not-json' } })
    await user.click(within(card).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(card).findByRole('alert')).toHaveProperty(
      'textContent',
      expect.stringContaining('Невалиден JSON'),
    )
    expect(mock.calls).toHaveLength(0)
  })

  test('shows tool execution errors', async () => {
    const user = userEvent.setup()
    const mock = installMockModelContext([searchTool])
    mock.setExecuteError(new Error('Upstream did not respond'))
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    const card = screen.getByRole('article')
    await user.click(within(card).getByRole('button', { name: 'Изврши алатка' }))

    expect(await within(card).findByText('Извршувањето не успеа')).toBeTruthy()
    expect(within(card).getByText('Upstream did not respond')).toBeTruthy()
  })

  test('refreshes the list on a toolchange event', async () => {
    const mock = installMockModelContext([searchTool])
    render(<AgentPage locale="mk" />)

    await screen.findByText('Search listings')
    mock.setTools([searchTool, saveTool])
    mock.triggerToolChange()

    expect(await screen.findByText('Save listing')).toBeTruthy()
    expect(screen.getByText(/WebMCP активен · 2 алатки/)).toBeTruthy()
  })

  test('renders the unsupported state with docs links and prompts', async () => {
    render(<AgentPage locale="en" />)

    expect(await screen.findByText('WebMCP is not available in this browser')).toBeTruthy()
    expect(screen.getByText(/document\.modelContext/)).toBeTruthy()

    const llms = screen.getByRole('link', { name: /llms\.txt/ })
    expect(llms.getAttribute('href')).toBe('/llms.txt')
    const openapi = screen.getByRole('link', { name: /OpenAPI/ })
    expect(openapi.getAttribute('href')).toBe('/api/openapi.json')
    const mcp = screen.getByRole('link', { name: /MCP/ })
    expect(mcp.getAttribute('href')).toBe('/mcp')

    expect(screen.getByText('Find a BMW under €10,000 in Skopje')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Agent playground' })).toBeTruthy()
  })

  test('copies an example prompt to the clipboard', async () => {
    const user = userEvent.setup()
    const writes: string[] = []
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          writes.push(text)
        },
      },
    })
    try {
      render(<AgentPage locale="en" />)
      await screen.findByText('WebMCP is not available in this browser')
      const copyButtons = screen.getAllByRole('button', { name: 'Copy prompt' })
      const first = copyButtons[0]
      if (!first) throw new Error('Expected a prompt copy button')
      await user.click(first)
      expect(writes).toEqual(['Find a BMW under €10,000 in Skopje'])
      expect(await screen.findByText('Copied')).toBeTruthy()
    } finally {
      if (clipboardDescriptor) {
        Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
      } else {
        Reflect.deleteProperty(navigator, 'clipboard')
      }
    }
  })
})
