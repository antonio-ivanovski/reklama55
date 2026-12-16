import { generateText, stepCountIs } from 'ai'

import {
  agentDelegationInputSchema,
  buildAgentDelegationResult,
  createAgentDelegationError,
  type AgentDelegationResult,
} from '#/lib/agent/delegation'
import type { Locale } from '#/lib/domain'

import { buildDelegatedAgentSystemPrompt } from './prompt.server'
import {
  createAgentProvider,
  createAgentToolCallGuard,
  getAgentRuntimePolicy,
  guardAgentTools,
  planAgentRuntimeStep,
  selectReadOnlyAgentTools,
} from './runtime.server'
import { createAgentTools } from './tools.server'

export type AgentDelegationGenerateText = typeof generateText

export interface RunAgentDelegationOptions {
  question: string
  locale?: Locale
  apiKey: string
  abortSignal?: AbortSignal
  generateText?: AgentDelegationGenerateText
  sessionId?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function collectToolResults(result: unknown): unknown[] {
  if (!isRecord(result)) return []
  if (Array.isArray(result.toolResults) && result.toolResults.length > 0) {
    return result.toolResults
  }
  if (!Array.isArray(result.steps)) return []
  return result.steps.flatMap((step) =>
    isRecord(step) && Array.isArray(step.toolResults) ? step.toolResults : [],
  )
}

function readAnswer(result: unknown): string {
  return isRecord(result) && typeof result.text === 'string' ? result.text : ''
}

/**
 * Runs a bounded, read-only delegated shopping lookup. Tool results are the
 * only source of listing and price evidence; provider failures and empty model
 * output are mapped to safe typed errors without logging question or error text.
 */
export async function runAgentDelegation(
  options: RunAgentDelegationOptions,
): Promise<AgentDelegationResult> {
  const parsed = agentDelegationInputSchema.safeParse({
    question: options.question,
    locale: options.locale,
  })
  if (!parsed.success) return createAgentDelegationError('INVALID_INPUT')
  const { question, locale } = parsed.data
  const apiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : ''
  if (!apiKey) return createAgentDelegationError('AGENT_NOT_CONFIGURED')

  const policy = getAgentRuntimePolicy('delegated')
  const guard = createAgentToolCallGuard(policy.maxServerToolCalls)
  const tools = guardAgentTools(selectReadOnlyAgentTools(createAgentTools(locale)), guard)
  const sessionId =
    typeof options.sessionId === 'string' && options.sessionId.trim().length > 0
      ? options.sessionId.trim().slice(0, 80)
      : crypto.randomUUID()
  const runGenerateText = options.generateText ?? generateText

  try {
    const provider = createAgentProvider(apiKey)
    const result = await runGenerateText({
      model: provider.go(policy.model),
      instructions: buildDelegatedAgentSystemPrompt({ locale }),
      prompt: question,
      tools,
      stopWhen: stepCountIs(policy.maxSteps),
      prepareStep: ({ stepNumber }) => planAgentRuntimeStep({ policy, guard, stepNumber }),
      reasoning: policy.reasoning,
      providerOptions: { opencode: { sessionId } },
      maxOutputTokens: policy.maxOutputTokens,
      toolCallConcurrency: policy.toolCallConcurrency,
      maxRetries: policy.maxRetries,
      abortSignal: options.abortSignal,
      timeout: {
        totalMs: policy.timeout.totalMs,
        stepMs: policy.timeout.stepMs,
        toolMs: policy.timeout.toolMs,
      },
    })
    return buildAgentDelegationResult({
      answer: readAnswer(result),
      toolResults: collectToolResults(result),
      locale,
    })
  } catch {
    return createAgentDelegationError('AGENT_UNAVAILABLE')
  }
}
