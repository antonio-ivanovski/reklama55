import { useEffect } from 'react'
import { useWebMCP, type WebMCPState } from 'use-webmcp-tool'

import type { AgentToolDefinition, AgentToolOverrides } from './define-tool'
import { toWebMcpOptions } from './define-tool'
import { registerToolsReady } from './webmcp-env'

export type UseAgentToolOptions<Output = unknown> = Pick<
  AgentToolOverrides<Output>,
  'enabled' | 'pending' | 'onError'
>

/**
 * Registers one registry tool through `useWebMCP`. Tool definitions are stable
 * module-level values, so schemas keep the same JSON serialization and the
 * browser does not re-register on every render.
 */
export function useAgentTool<Input, Output>(
  tool: AgentToolDefinition<Input, Output>,
  options: UseAgentToolOptions<Output> = {},
): WebMCPState {
  const { enabled, pending, onError } = options
  return useWebMCP<Record<string, unknown>, Output>(
    toWebMcpOptions(tool, { enabled, pending, onError }),
  )
}

/**
 * Announces an async readiness promise to the browser so hosts wait for route
 * data or store hydration before reading the page's tools.
 */
export function useToolsReady(promise: Promise<unknown> | null | undefined): void {
  useEffect(() => {
    if (!promise) return
    registerToolsReady(promise)
  }, [promise])
}
