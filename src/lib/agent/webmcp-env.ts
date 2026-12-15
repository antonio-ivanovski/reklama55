import type { WebMCP } from 'webmcp-types'

import { ToolError } from './format'

export function isWebMcpSupported(): boolean {
  return typeof document !== 'undefined' && Boolean(document.modelContext)
}

export function getModelContext(): WebMCP.ModelContext | null {
  if (typeof document === 'undefined') return null
  return document.modelContext ?? null
}

export async function listWebMcpTools(
  options?: WebMCP.ModelContextGetToolOptions,
): Promise<WebMCP.Tool[]> {
  const context = getModelContext()
  if (!context || typeof context.getTools !== 'function') return []
  return await context.getTools(options)
}

export async function executeWebMcpTool(
  toolOrName: WebMCP.Tool | string,
  args: Record<string, unknown> = {},
  options: WebMCP.ModelContextExecuteToolOptions = {},
): Promise<string> {
  const context = getModelContext()
  if (!context) {
    throw new ToolError(
      'WebMCP is not available in this browser. Open this page in a WebMCP-enabled browser to run tools.',
      { code: 'WEBMCP_UNSUPPORTED', retryable: false },
    )
  }

  if (typeof toolOrName === 'string') {
    const tools = typeof context.getTools === 'function' ? await context.getTools() : []
    const match = tools.find((tool) => tool.name === toolOrName)
    if (!match) {
      throw new ToolError(
        `Tool "${toolOrName}" is not registered on this page. Check the available tools or open the page that provides it.`,
        { code: 'TOOL_NOT_FOUND', retryable: false },
      )
    }
    return await context.executeTool(match, args, options)
  }

  return await context.executeTool(toolOrName, args, options)
}

export function registerToolsReady(promise: Promise<unknown>): void {
  const context = getModelContext()
  if (!context || typeof context.waitForToolsUntil !== 'function') return
  // Readiness only needs settlement; avoid unhandled rejections from the caller's promise.
  void promise.catch(() => {})
  try {
    context.waitForToolsUntil(promise)
  } catch {
    // Readiness is a hint; a failure to announce it must not break tool registration.
  }
}

export function onToolChange(listener: () => void): () => void {
  const context = getModelContext()
  if (!context) return () => {}
  const handler = (): void => listener()
  context.addEventListener('toolchange', handler)
  return () => context.removeEventListener('toolchange', handler)
}
