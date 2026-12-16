import { isStaticToolUIPart, safeValidateUIMessages, type UIMessage } from 'ai'

import { AGENT_MAX_MESSAGES } from '#/lib/agent/chat'

import type { AgentTools } from './tools.server'

export const MAX_HISTORY_TEXT_CHARS = 20_000
export const MAX_HISTORY_PAYLOAD_CHARS = 40_000

export type AgentHistoryResult =
  | { ok: true; messages: UIMessage[] }
  | { ok: false; status: number; code: string; message: string }

function invalidHistory(): AgentHistoryResult {
  return {
    ok: false,
    status: 400,
    code: 'INVALID_MESSAGES',
    message: 'Conversation messages are invalid.',
  }
}

function historyTooLong(): AgentHistoryResult {
  return {
    ok: false,
    status: 413,
    code: 'CONVERSATION_TOO_LONG',
    message: 'Conversation is too long. Start a new chat.',
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isKnownToolName(tools: AgentTools, name: string): boolean {
  return Object.hasOwn(tools, name)
}

/**
 * Client-supplied history is untrusted. Reject disallowed roles, part kinds
 * and tool names before AI SDK validation can normalize unknown terminal tool
 * parts into dynamic tool parts.
 */
function precheckRawMessages(rawMessages: unknown, tools: AgentTools): boolean {
  if (!Array.isArray(rawMessages)) return false
  for (const rawMessage of rawMessages) {
    if (!isRecord(rawMessage)) return false
    const role = rawMessage.role
    if (role !== 'user' && role !== 'assistant') return false
    if (!Array.isArray(rawMessage.parts)) return false
    for (const rawPart of rawMessage.parts) {
      if (!isRecord(rawPart) || typeof rawPart.type !== 'string') return false
      const type = rawPart.type
      if (role === 'user') {
        if (type !== 'text') return false
        continue
      }
      if (type === 'text' || type === 'reasoning' || type === 'step-start') continue
      if (type.startsWith('tool-')) {
        if (!isKnownToolName(tools, type.slice('tool-'.length))) return false
        continue
      }
      // File, source, dynamic-tool, data, custom, steering and unknown parts
      // are not part of the assistant chat contract.
      return false
    }
  }
  return true
}

function sanitizeAssistantToolPart(
  part: UIMessage['parts'][number],
  tools: AgentTools,
): UIMessage['parts'][number] | null | 'invalid' {
  if (part.type === 'dynamic-tool') {
    // AI SDK normalizes known terminal tools with invalid or empty input to
    // dynamic tool parts. Drop them as corrupt/incomplete history.
    return null
  }
  if (!isStaticToolUIPart(part)) return 'invalid'
  const toolName = part.type.slice('tool-'.length)
  if (!isKnownToolName(tools, toolName)) return 'invalid'
  if (part.state === 'input-streaming' || part.state === 'input-available') {
    // An interrupted call has no usable result; drop it so the next turn does
    // not send a dangling tool call to the model.
    return null
  }
  if (part.state === 'output-available') {
    if (part.preliminary === true || part.output === undefined) return null
    return {
      type: part.type,
      toolCallId: part.toolCallId,
      state: 'output-available',
      input: part.input,
      output: part.output,
    }
  }
  if (part.state === 'output-error') {
    if (part.input === undefined) return null
    return {
      type: part.type,
      toolCallId: part.toolCallId,
      state: 'output-error',
      input: part.input,
      errorText: part.errorText,
    }
  }
  // Approvals and output-denied are not enabled for agent chat tools.
  return 'invalid'
}

function sanitizeValidatedMessages(messages: UIMessage[], tools: AgentTools): UIMessage[] | null {
  const sanitized: UIMessage[] = []
  const lastIndex = messages.length - 1
  for (const [messageIndex, message] of messages.entries()) {
    const keepReasoning = messageIndex === lastIndex && message.role === 'assistant'
    const parts: UIMessage['parts'] = []
    for (const part of message.parts) {
      if (message.role === 'user') {
        if (part.type !== 'text') return null
        if (part.text.length > 0) parts.push({ type: 'text', text: part.text })
        continue
      }
      if (part.type === 'text') {
        if (part.text.length > 0) parts.push({ type: 'text', text: part.text })
        continue
      }
      if (part.type === 'reasoning') {
        // Keep active-continuation reasoning for provider tool-call
        // compatibility, but strip reasoning and provider metadata from prior
        // turns. Opaque provider metadata is never replayed from the client.
        if (keepReasoning && part.text.length > 0) {
          parts.push({ type: 'reasoning', text: part.text })
        }
        continue
      }
      if (part.type === 'step-start') {
        parts.push({ type: 'step-start' })
        continue
      }
      const toolPart = sanitizeAssistantToolPart(part, tools)
      if (toolPart === 'invalid') return null
      if (toolPart) parts.push(toolPart)
    }
    if (parts.length === 0) continue
    if (message.role === 'assistant' && !parts.some((part) => part.type !== 'step-start')) {
      continue
    }
    // Message metadata, part provider metadata, citations, titles, approvals
    // and other opaque fields are intentionally not copied.
    sanitized.push({ id: message.id, role: message.role, parts })
  }
  return sanitized
}

function splitTurns(messages: UIMessage[]): UIMessage[][] {
  const turns: UIMessage[][] = []
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push([message])
    } else if (turns.length > 0) {
      turns[turns.length - 1]?.push(message)
    }
    // Leading assistant messages without a preceding user message are orphan
    // history from client-side slicing and are dropped.
  }
  return turns
}

function historyMetrics(messages: UIMessage[]): {
  textChars: number
  payloadChars: number
} {
  let textChars = 0
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type === 'text') textChars += part.text.length
    }
  }
  return { textChars, payloadChars: JSON.stringify(messages).length }
}

function historyExceedsLimits(messages: UIMessage[]): boolean {
  if (messages.length > AGENT_MAX_MESSAGES) return true
  const { textChars, payloadChars } = historyMetrics(messages)
  return textChars > MAX_HISTORY_TEXT_CHARS || payloadChars > MAX_HISTORY_PAYLOAD_CHARS
}

function trimWholeTurns(messages: UIMessage[]): UIMessage[] | null {
  const turns = splitTurns(messages)
  if (turns.length === 0) return null
  let keptTurns = turns
  let kept = keptTurns.flat()
  while (keptTurns.length > 1 && historyExceedsLimits(kept)) {
    keptTurns = keptTurns.slice(1)
    kept = keptTurns.flat()
  }
  if (historyExceedsLimits(kept)) return null
  if (!kept.some((message) => message.role === 'user')) return null
  return kept
}

/**
 * Validates, sanitizes and bounds untrusted client chat history before it is
 * converted to model messages. Known tool inputs are validated through AI SDK
 * schemas; tool outputs remain untrusted, unauthenticated data.
 */
export async function prepareAgentHistory(
  rawMessages: unknown,
  tools: AgentTools,
): Promise<AgentHistoryResult> {
  if (!precheckRawMessages(rawMessages, tools)) return invalidHistory()
  const validation = await safeValidateUIMessages({ messages: rawMessages, tools })
  if (!validation.success) return invalidHistory()
  const sanitized = sanitizeValidatedMessages(validation.data, tools)
  if (sanitized === null || sanitized.length === 0) return invalidHistory()
  const trimmed = trimWholeTurns(sanitized)
  if (trimmed === null) {
    if (sanitized.some((message) => message.role === 'user')) return historyTooLong()
    return invalidHistory()
  }
  return { ok: true, messages: trimmed }
}
