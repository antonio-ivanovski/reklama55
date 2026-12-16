import { createOpenCode } from '@opencode/ai-sdk-provider'
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from 'ai'

import { AGENT_MAX_MESSAGES, agentChatBodySchema, type AgentRequestContext } from '#/lib/agent/chat'
import type { Locale } from '#/lib/domain'
import {
  checkAgentRateLimit,
  getClientIp,
  rateLimitExceededResponse,
} from '#/server/security.server'

import { buildAgentSystemPrompt } from './prompt.server'
import { createAgentTools } from './tools.server'

export const AGENT_MODEL = 'deepseek-v4.1-flash'
export const AGENT_REASONING = 'low' as const
const AGENT_USER_AGENT = 'reklama55-agent/1.0'
const MAX_BODY_CHARS = 96_000
const MAX_HISTORY_TEXT_CHARS = 20_000
const MAX_OUTPUT_TOKENS = 1_400
export const AGENT_MAX_TOOL_STEPS = 8

function jsonResponse(body: unknown, status: number, headers?: HeadersInit): Response {
  const merged = new Headers(headers)
  merged.set('Content-Type', 'application/json; charset=utf-8')
  merged.set('Cache-Control', 'no-store')
  return new Response(JSON.stringify(body), { status, headers: merged })
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  retryable = false,
  headers?: HeadersInit,
): Response {
  return jsonResponse({ error: { code, message, retryable } }, status, headers)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSameOriginRequest(request: Request): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false
  const origin = request.headers.get('origin')
  if (!origin) return true
  try {
    return new URL(origin).origin === new URL(request.url).origin
  } catch {
    return false
  }
}

function messageTextLength(messages: UIMessage[]): number {
  let total = 0
  for (const message of messages) {
    if (!Array.isArray(message.parts)) continue
    for (const part of message.parts) {
      if (isRecord(part) && part.type === 'text' && typeof part.text === 'string') {
        total += part.text.length
      }
    }
  }
  return total
}

function trimHistory(messages: UIMessage[]): UIMessage[] {
  let trimmed = messages.slice(-AGENT_MAX_MESSAGES)
  while (trimmed.length > 1 && messageTextLength(trimmed) > MAX_HISTORY_TEXT_CHARS) {
    trimmed = trimmed.slice(1)
  }
  return trimmed
}

export interface ParsedAgentChatRequest {
  conversationId: string
  locale: Locale
  context?: AgentRequestContext
  messages: UIMessage[]
}

export async function parseAgentChatRequest(
  raw: string,
): Promise<
  | { ok: true; value: ParsedAgentChatRequest }
  | { ok: false; status: number; code: string; message: string }
> {
  if (raw.length > MAX_BODY_CHARS) {
    return {
      ok: false,
      status: 413,
      code: 'REQUEST_TOO_LARGE',
      message: 'Request body is too large.',
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      message: 'Request body must be valid JSON.',
    }
  }
  const bodyResult = agentChatBodySchema.safeParse(parsed)
  if (!bodyResult.success) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_REQUEST',
      message: 'Request body does not match the chat schema.',
    }
  }
  const validation = await safeValidateUIMessages({ messages: bodyResult.data.messages })
  if (!validation.success) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MESSAGES',
      message: 'Conversation messages are invalid.',
    }
  }
  const messages = trimHistory(validation.data)
  if (messages.length === 0) {
    return { ok: false, status: 400, code: 'INVALID_MESSAGES', message: 'Conversation is empty.' }
  }
  if (messageTextLength(messages) > MAX_HISTORY_TEXT_CHARS) {
    return {
      ok: false,
      status: 413,
      code: 'CONVERSATION_TOO_LONG',
      message: 'Conversation is too long. Start a new chat.',
    }
  }
  return {
    ok: true,
    value: {
      conversationId: bodyResult.data.conversationId,
      locale: bodyResult.data.locale,
      ...(bodyResult.data.context ? { context: bodyResult.data.context } : {}),
      messages,
    },
  }
}

function safeErrorName(error: unknown): string {
  if (error instanceof Error) return error.name.slice(0, 60)
  return typeof error === 'string' ? error.slice(0, 60) : 'unknown'
}

function extractOpenCodeUsage(providerMetadata: unknown): Record<string, unknown> | undefined {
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

export async function handleAgentChatRequest(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Use POST.', false, { Allow: 'POST' })
  }
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, 'FORBIDDEN_ORIGIN', 'Cross-origin requests are not allowed.')
  }
  const rate = await checkAgentRateLimit(env, getClientIp(request))
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds ?? 60)
  }
  if (env.AGENT_ENABLED === 'false' || env.AGENT_ENABLED === '0') {
    return errorResponse(503, 'AGENT_DISABLED', 'The assistant is disabled right now.', true)
  }
  const apiKey = env.OPENCODE_API_KEY?.trim()
  if (!apiKey) {
    return errorResponse(
      503,
      'AGENT_NOT_CONFIGURED',
      'The assistant is not configured. Set OPENCODE_API_KEY.',
      true,
    )
  }
  const contentLength = Number(request.headers.get('content-length') ?? '')
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_CHARS) {
    return errorResponse(413, 'REQUEST_TOO_LARGE', 'Request body is too large.')
  }
  let raw: string
  try {
    raw = await request.text()
  } catch {
    return errorResponse(400, 'INVALID_REQUEST', 'Could not read request body.')
  }
  const parsed = await parseAgentChatRequest(raw)
  if (!parsed.ok) {
    return errorResponse(parsed.status, parsed.code, parsed.message)
  }
  const { conversationId, locale, context, messages } = parsed.value
  const requestId = request.headers.get('x-request-id')?.slice(0, 80) ?? crypto.randomUUID()
  const tools = createAgentTools(locale)
  let modelMessages
  try {
    modelMessages = await convertToModelMessages(messages, { tools })
  } catch {
    return errorResponse(400, 'INVALID_MESSAGES', 'Conversation messages could not be converted.')
  }

  const opencode = createOpenCode({
    apiKey,
    headers: { 'User-Agent': AGENT_USER_AGENT },
  })
  const streamErrorMessage =
    locale === 'mk'
      ? 'Асистентот е привремено недостапен. Обиди се повторно.'
      : 'The assistant is temporarily unavailable. Try again.'

  try {
    const result = streamText({
      model: opencode.go(AGENT_MODEL),
      instructions: buildAgentSystemPrompt({ locale, context }),
      messages: modelMessages,
      tools,
      stopWhen: stepCountIs(AGENT_MAX_TOOL_STEPS),
      // Reserve the last step for a final text answer even if the model still
      // wants another tool call (for example after a complex filter lookup).
      prepareStep: ({ stepNumber }) =>
        stepNumber >= AGENT_MAX_TOOL_STEPS - 1 ? { toolChoice: 'none' } : {},
      reasoning: AGENT_REASONING,
      providerOptions: { opencode: { sessionId: conversationId } },
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      toolCallConcurrency: 2,
      maxRetries: 1,
      abortSignal: request.signal,
      timeout: {
        totalMs: 60_000,
        stepMs: 30_000,
        firstChunkMs: 20_000,
        chunkMs: 15_000,
        toolMs: 20_000,
      },
      onError: ({ error }) => {
        console.error(
          JSON.stringify({
            message: 'agent model error',
            requestId,
            errorName: safeErrorName(error),
          }),
        )
      },
      onEnd: (event) => {
        console.log(
          JSON.stringify({
            message: 'agent chat finished',
            requestId,
            model: AGENT_MODEL,
            reasoning: AGENT_REASONING,
            steps: event.stepNumber + 1,
            finishReason: event.finishReason,
            usage: {
              inputTokens: event.usage.inputTokens ?? null,
              outputTokens: event.usage.outputTokens ?? null,
              totalTokens: event.usage.totalTokens ?? null,
            },
            opencodeUsage: extractOpenCodeUsage(event.providerMetadata) ?? null,
          }),
        )
      },
    })

    const stream = toUIMessageStream({
      stream: result.stream,
      redactToolErrors: true,
      onError: (error) => {
        console.error(
          JSON.stringify({
            message: 'agent stream error',
            requestId,
            errorName: safeErrorName(error),
          }),
        )
        return streamErrorMessage
      },
    })
    const response = createUIMessageStreamResponse({
      stream,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
      },
    })
    response.headers.set('Cache-Control', 'no-store')
    return response
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'agent chat failed to start',
        requestId,
        errorName: safeErrorName(error),
      }),
    )
    return errorResponse(500, 'AGENT_UNAVAILABLE', streamErrorMessage, true)
  }
}
