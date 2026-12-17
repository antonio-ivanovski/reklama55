import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  hasToolCall,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from 'ai'

import {
  AGENT_CHAT_REQUEST_MAX_BYTES,
  agentChatBodySchema,
  type AgentRequestContext,
} from '#/lib/agent/chat'
import type { Locale } from '#/lib/domain'
import { readBoundedText } from '#/server/request-body.server'
import {
  checkAgentRateLimit,
  getClientIp,
  getRequestId,
  rateLimitExceededResponse,
} from '#/server/security.server'

import { prepareAgentHistory } from './history.server'
import { buildAgentSystemPrompt } from './prompt.server'
import {
  AGENT_MAX_TOOL_STEPS,
  AGENT_MODEL,
  AGENT_REASONING,
  buildAgentRuntimeTelemetry,
  createAgentProvider,
  createAgentToolCallGuard,
  extractOpenCodeUsage,
  getAgentRuntimePolicy,
  guardAgentTools,
  planAgentRuntimeStep,
} from './runtime.server'
import { questionLimitReached } from './shopping.server'
import { createAgentTools } from './tools.server'

export { AGENT_MAX_TOOL_STEPS, AGENT_MODEL, AGENT_REASONING }

const MAX_BODY_CHARS = AGENT_CHAT_REQUEST_MAX_BYTES
const MAX_BODY_BYTES = AGENT_CHAT_REQUEST_MAX_BYTES
const utf8Encoder = new TextEncoder()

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
  if (raw.length > MAX_BODY_CHARS || utf8Encoder.encode(raw).byteLength > MAX_BODY_BYTES) {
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
  const history = await prepareAgentHistory(
    bodyResult.data.messages,
    createAgentTools(bodyResult.data.locale),
  )
  if (!history.ok) {
    return {
      ok: false,
      status: history.status,
      code: history.code,
      message: history.message,
    }
  }
  return {
    ok: true,
    value: {
      conversationId: bodyResult.data.conversationId,
      locale: bodyResult.data.locale,
      ...(bodyResult.data.context ? { context: bodyResult.data.context } : {}),
      messages: history.messages,
    },
  }
}

function safeErrorName(error: unknown): string {
  if (error instanceof Error) return error.name.slice(0, 60)
  return typeof error === 'string' ? error.slice(0, 60) : 'unknown'
}

export async function handleAgentChatRequest(request: Request, env: Env): Promise<Response> {
  const requestId = getRequestId(request)
  if (request.method !== 'POST') {
    return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Use POST.', false, { Allow: 'POST' })
  }
  if (!isSameOriginRequest(request)) {
    return errorResponse(403, 'FORBIDDEN_ORIGIN', 'Cross-origin requests are not allowed.')
  }
  const rate = await checkAgentRateLimit(env, getClientIp(request), 'chat', requestId)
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
  let raw: string | null
  try {
    raw = await readBoundedText(request, MAX_BODY_BYTES)
  } catch {
    return errorResponse(400, 'INVALID_REQUEST', 'Could not read request body.')
  }
  if (raw === null) {
    return errorResponse(413, 'REQUEST_TOO_LARGE', 'Request body is too large.')
  }
  const parsed = await parseAgentChatRequest(raw)
  if (!parsed.ok) {
    return errorResponse(parsed.status, parsed.code, parsed.message)
  }
  const { conversationId, locale, context, messages } = parsed.value
  const policy = getAgentRuntimePolicy('interactive')
  const toolCallGuard = createAgentToolCallGuard(policy.maxServerToolCalls)
  const key = env.EXA_API_KEY?.trim()
  const tools = guardAgentTools(
    createAgentTools(locale, {
      shopping: key ? { apiKey: key, origin: new URL(request.url).origin } : undefined,
    }),
    toolCallGuard,
  )
  const limit = questionLimitReached(messages)
  const activeTools = (Object.keys(tools) as (keyof typeof tools)[]).filter(
    (name) => !(name === 'ask_question' && limit) && !(name === 'research_product' && !key),
  )
  let modelMessages
  try {
    modelMessages = await convertToModelMessages(messages, {
      tools,
      ignoreIncompleteToolCalls: true,
    })
  } catch {
    return errorResponse(400, 'INVALID_MESSAGES', 'Conversation messages could not be converted.')
  }

  const opencode = createAgentProvider(apiKey)
  const streamErrorMessage =
    locale === 'mk'
      ? 'Асистентот е привремено недостапен. Обиди се повторно.'
      : 'The assistant is temporarily unavailable. Try again.'
  const startedAt = Date.now()

  try {
    const result = streamText({
      model: opencode.go(policy.model),
      instructions: buildAgentSystemPrompt({ locale, context }),
      messages: modelMessages,
      tools,
      activeTools,
      stopWhen: [stepCountIs(policy.maxSteps), hasToolCall('ask_question')],
      // Reserve the last step for a final text answer even if the model still
      // wants another tool call (for example after a complex filter lookup).
      prepareStep: ({ stepNumber }) =>
        planAgentRuntimeStep({ policy, guard: toolCallGuard, stepNumber }),
      reasoning: policy.reasoning,
      providerOptions: { opencode: { sessionId: conversationId } },
      maxOutputTokens: policy.maxOutputTokens,
      toolCallConcurrency: policy.toolCallConcurrency,
      maxRetries: policy.maxRetries,
      abortSignal: request.signal,
      timeout: policy.timeout,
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
            model: policy.model,
            reasoning: policy.reasoning,
            steps: event.stepNumber + 1,
            finishReason: event.finishReason,
            usage: {
              inputTokens: event.usage.inputTokens ?? null,
              outputTokens: event.usage.outputTokens ?? null,
              totalTokens: event.usage.totalTokens ?? null,
            },
            opencodeUsage: extractOpenCodeUsage(event.providerMetadata) ?? null,
            ...buildAgentRuntimeTelemetry({
              toolCalls: event.toolCalls.length,
              guard: toolCallGuard,
              elapsedMs: Date.now() - startedAt,
            }),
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
