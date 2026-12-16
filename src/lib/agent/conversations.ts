import type { UIMessage } from 'ai'

import {
  AGENT_CHAT_REQUEST_MAX_BYTES,
  AGENT_CHAT_STORAGE_KEY,
  AGENT_CLIENT_TOOL_NAMES,
  AGENT_MAX_MESSAGES,
  AGENT_SERVER_TOOL_NAMES,
} from './chat'

export const AGENT_CONVERSATIONS_STORAGE_KEY = 'agent-chat:v2'
export const AGENT_LEGACY_CHAT_STORAGE_KEY = AGENT_CHAT_STORAGE_KEY
export const AGENT_CONVERSATIONS_VERSION = 2 as const
export const AGENT_CONVERSATION_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/
export const AGENT_MAX_CONVERSATIONS = 12
export const AGENT_MAX_CONVERSATION_MESSAGES = AGENT_MAX_MESSAGES
export const AGENT_MAX_CONVERSATION_CHARS = AGENT_CHAT_REQUEST_MAX_BYTES
/** UTF-8 byte cap aligned with the `/api/agent/chat` request body limit. */
export const AGENT_MAX_CONVERSATION_BYTES = AGENT_CHAT_REQUEST_MAX_BYTES
export const AGENT_MAX_TOTAL_CHARS = 500_000
export const AGENT_MAX_CONVERSATION_TITLE_CHARS = 60
export const AGENT_MAX_MESSAGE_PARTS = 64
export const AGENT_MAX_PART_TEXT_CHARS = 20_000
export const AGENT_MAX_TOOL_ERROR_CHARS = 1_000

const MAX_MESSAGE_ID_CHARS = 200
const MAX_TOOL_CALL_ID_CHARS = 200
const MAX_TIMESTAMP_CHARS = 40
const EPOCH_ISO = new Date(0).toISOString()
const TITLE_CONTROL_PATTERN = /[\p{Cc}\p{Cf}]+/gu

const KNOWN_TOOL_NAMES: ReadonlySet<string> = new Set([
  ...AGENT_SERVER_TOOL_NAMES,
  ...AGENT_CLIENT_TOOL_NAMES,
])

export interface AgentConversation {
  id: string
  title: string
  messages: UIMessage[]
  createdAt: string
  updatedAt: string
}

export interface AgentConversationsDocument {
  version: typeof AGENT_CONVERSATIONS_VERSION
  activeId: string
  conversations: AgentConversation[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeStringify(value: unknown): string | null {
  try {
    return JSON.stringify(value)
  } catch {
    return null
  }
}

const utf8Encoder = new TextEncoder()

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).byteLength
}

function cloneJson(value: unknown): { ok: true; value: unknown } | { ok: false } {
  try {
    const serialized = JSON.stringify(value)
    if (
      serialized === undefined ||
      serialized.length > AGENT_MAX_CONVERSATION_CHARS ||
      utf8ByteLength(serialized) > AGENT_MAX_CONVERSATION_BYTES
    ) {
      return { ok: false }
    }
    return { ok: true, value: JSON.parse(serialized) as unknown }
  } catch {
    return { ok: false }
  }
}

function sanitizeTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_TIMESTAMP_CHARS) return null
  return trimmed
}

function timestampValue(value: string): number {
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

export function isValidAgentConversationId(value: unknown): value is string {
  return typeof value === 'string' && AGENT_CONVERSATION_ID_PATTERN.test(value)
}

export function createAgentConversationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      const id = crypto.randomUUID()
      if (isValidAgentConversationId(id)) return id
    }
  } catch {
    // Fall back to the non-cryptographic id below.
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createAgentConversation(
  id?: string,
  now = new Date().toISOString(),
): AgentConversation {
  const timestamp = sanitizeTimestamp(now) ?? new Date().toISOString()
  return {
    id: isValidAgentConversationId(id) ? id : createAgentConversationId(),
    title: '',
    messages: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

export function normalizeConversationTitle(value: string): string {
  const cleaned = value.replace(TITLE_CONTROL_PATTERN, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  const chars = Array.from(cleaned)
  if (chars.length <= AGENT_MAX_CONVERSATION_TITLE_CHARS) return cleaned
  return `${chars
    .slice(0, AGENT_MAX_CONVERSATION_TITLE_CHARS - 1)
    .join('')
    .trimEnd()}…`
}

export function deriveConversationTitle(messages: unknown): string {
  if (!Array.isArray(messages)) return ''
  for (const rawMessage of messages) {
    if (!isRecord(rawMessage) || rawMessage.role !== 'user') continue
    if (!Array.isArray(rawMessage.parts)) continue
    const text = rawMessage.parts
      .map((part) =>
        isRecord(part) && part.type === 'text' && typeof part.text === 'string' ? part.text : '',
      )
      .filter(Boolean)
      .join(' ')
    const title = normalizeConversationTitle(text)
    if (title) return title
  }
  return ''
}

export function sortAgentConversations(
  conversations: readonly AgentConversation[],
): AgentConversation[] {
  return conversations.toSorted((a, b) => {
    const updated = timestampValue(b.updatedAt) - timestampValue(a.updatedAt)
    if (updated !== 0) return updated
    const created = timestampValue(b.createdAt) - timestampValue(a.createdAt)
    if (created !== 0) return created
    return a.id.localeCompare(b.id)
  })
}

type SanitizedPart = UIMessage['parts'][number]

function sanitizeTextPart(
  raw: Record<string, unknown>,
  role: 'user' | 'assistant',
): SanitizedPart | null {
  if (typeof raw.text !== 'string' || raw.text.length === 0) return null
  const text = raw.text.slice(0, AGENT_MAX_PART_TEXT_CHARS)
  if (role === 'user') return { type: 'text', text }
  const part: { type: 'text'; text: string; state?: 'streaming' | 'done' } = {
    type: 'text',
    text,
  }
  if (raw.state === 'streaming' || raw.state === 'done') part.state = raw.state
  return part
}

function sanitizeReasoningPart(raw: Record<string, unknown>): SanitizedPart | null {
  if (typeof raw.text !== 'string' || raw.text.length === 0) return null
  const part: { type: 'reasoning'; text: string; state?: 'streaming' | 'done' } = {
    type: 'reasoning',
    text: raw.text.slice(0, AGENT_MAX_PART_TEXT_CHARS),
  }
  if (raw.state === 'streaming' || raw.state === 'done') part.state = raw.state
  return part
}

function sanitizeToolPart(raw: Record<string, unknown>): SanitizedPart | null {
  if (typeof raw.type !== 'string' || !raw.type.startsWith('tool-')) return null
  const toolName = raw.type.slice('tool-'.length)
  if (!KNOWN_TOOL_NAMES.has(toolName)) return null
  if (
    typeof raw.toolCallId !== 'string' ||
    raw.toolCallId.trim().length === 0 ||
    raw.toolCallId.length > MAX_TOOL_CALL_ID_CHARS
  ) {
    return null
  }
  if (raw.state === 'output-available') {
    if (raw.preliminary === true) return null
    const input = cloneJson(raw.input)
    if (!input.ok) return null
    const output = cloneJson(raw.output)
    if (!output.ok) return null
    return {
      type: `tool-${toolName}`,
      toolCallId: raw.toolCallId,
      state: 'output-available',
      input: input.value,
      output: output.value,
    }
  }
  if (raw.state === 'output-error') {
    if (typeof raw.errorText !== 'string') return null
    const input = cloneJson(raw.input)
    if (!input.ok) return null
    return {
      type: `tool-${toolName}`,
      toolCallId: raw.toolCallId,
      state: 'output-error',
      input: input.value,
      errorText: raw.errorText.slice(0, AGENT_MAX_TOOL_ERROR_CHARS),
    }
  }
  return null
}

function sanitizePart(rawPart: unknown, role: 'user' | 'assistant'): SanitizedPart | null {
  if (!isRecord(rawPart) || typeof rawPart.type !== 'string') return null
  if (role === 'user') {
    if (rawPart.type !== 'text') return null
    return sanitizeTextPart(rawPart, 'user')
  }
  if (rawPart.type === 'text') return sanitizeTextPart(rawPart, 'assistant')
  if (rawPart.type === 'reasoning') return sanitizeReasoningPart(rawPart)
  if (rawPart.type === 'step-start') return { type: 'step-start' }
  if (rawPart.type.startsWith('tool-')) return sanitizeToolPart(rawPart)
  return null
}

function sanitizeMessage(raw: unknown): UIMessage | null {
  if (!isRecord(raw)) return null
  const role = raw.role
  if (role !== 'user' && role !== 'assistant') return null
  if (typeof raw.id !== 'string') return null
  const id = raw.id
  if (id.length === 0 || id.length > MAX_MESSAGE_ID_CHARS) return null
  if (!Array.isArray(raw.parts)) return null
  const parts: SanitizedPart[] = []
  for (const rawPart of raw.parts) {
    if (parts.length >= AGENT_MAX_MESSAGE_PARTS) break
    const part = sanitizePart(rawPart, role)
    if (part) parts.push(part)
  }
  if (parts.length === 0) return null
  if (role === 'assistant' && !parts.some((part) => part.type !== 'step-start')) return null
  return { id, role, parts }
}

function messagesFitConversationBudget(messages: UIMessage[]): boolean {
  const serialized = safeStringify(messages)
  return (
    serialized !== null &&
    serialized.length <= AGENT_MAX_CONVERSATION_CHARS &&
    utf8ByteLength(serialized) <= AGENT_MAX_CONVERSATION_BYTES
  )
}

function dropOldestWholeTurn(messages: UIMessage[]): UIMessage[] {
  const userStarts = messages.flatMap((message, index) => (message.role === 'user' ? [index] : []))
  if (userStarts.length === 0) return messages.slice(1)
  if (userStarts.length === 1) {
    const firstUser = userStarts[0] ?? 0
    return firstUser > 0 ? messages.slice(firstUser) : []
  }
  return messages.slice(userStarts[1] ?? 1)
}

export function sanitizeAgentMessages(input: unknown): UIMessage[] {
  if (!Array.isArray(input)) return []
  const rawMessages = input.slice(-AGENT_MAX_CONVERSATION_MESSAGES)
  const seenIds = new Set<string>()
  let messages: UIMessage[] = []
  for (const rawMessage of rawMessages) {
    const message = sanitizeMessage(rawMessage)
    if (!message || seenIds.has(message.id)) continue
    seenIds.add(message.id)
    messages.push(message)
  }
  while (messages.length > 0 && !messagesFitConversationBudget(messages)) {
    const next = dropOldestWholeTurn(messages)
    if (next.length >= messages.length) return []
    messages = next
  }
  return messagesFitConversationBudget(messages) ? messages : []
}

/**
 * Fits outgoing chat history under the server request byte budget by dropping
 * the oldest complete user turns. If the latest turn alone is too large it is
 * still sent so the server can return its explicit too-large error.
 */
export function trimAgentMessagesForRequest(
  messages: readonly UIMessage[],
  envelope: object,
  maxBytes = AGENT_CHAT_REQUEST_MAX_BYTES,
): UIMessage[] {
  const all = [...messages]
  if (all.length === 0) return []
  const fits = (items: readonly UIMessage[]): boolean => {
    const body = safeStringify({ ...envelope, messages: items })
    return body !== null && utf8ByteLength(body) <= maxBytes
  }
  if (fits(all)) return all
  const userStarts = all.flatMap((message, index) => (message.role === 'user' ? [index] : []))
  if (userStarts.length === 0) return all.slice(-1)
  for (const start of userStarts) {
    const candidate = all.slice(start)
    if (fits(candidate)) return candidate
  }
  return all.slice(userStarts[userStarts.length - 1] ?? 0)
}

function sanitizeConversation(raw: unknown): AgentConversation | null {
  if (!isRecord(raw)) return null
  const id = raw.id
  if (!isValidAgentConversationId(id)) return null
  if (!Array.isArray(raw.messages)) return null
  const messages = sanitizeAgentMessages(raw.messages)
  const createdAtRaw = sanitizeTimestamp(raw.createdAt)
  const updatedAtRaw = sanitizeTimestamp(raw.updatedAt)
  const createdAt = createdAtRaw ?? updatedAtRaw ?? EPOCH_ISO
  const updatedAt = updatedAtRaw ?? createdAtRaw ?? EPOCH_ISO
  const storedTitle = typeof raw.title === 'string' ? normalizeConversationTitle(raw.title) : ''
  return {
    id,
    title: storedTitle || deriveConversationTitle(messages),
    messages,
    createdAt,
    updatedAt,
  }
}

function findLastIndex<T>(
  items: readonly T[],
  predicate: (item: T, index: number) => boolean,
): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item !== undefined && predicate(item, index)) return index
  }
  return -1
}

function capConversationDocument(
  activeId: string,
  conversations: readonly AgentConversation[],
): AgentConversationsDocument | null {
  if (!conversations.some((conversation) => conversation.messages.length > 0)) return null
  const withActive = conversations.filter(
    (conversation) => conversation.messages.length > 0 || conversation.id === activeId,
  )
  const sorted = sortAgentConversations(withActive)
  const activeExists = sorted.some((conversation) => conversation.id === activeId)
  const resolvedActiveId = activeExists ? activeId : sorted[0]?.id
  if (!resolvedActiveId) return null

  let kept = sorted.slice(0, AGENT_MAX_CONVERSATIONS)
  if (!kept.some((conversation) => conversation.id === resolvedActiveId)) {
    const activeConversation = sorted.find((conversation) => conversation.id === resolvedActiveId)
    if (!activeConversation) return null
    kept = sortAgentConversations([
      activeConversation,
      ...sorted
        .filter((conversation) => conversation.id !== resolvedActiveId)
        .slice(0, AGENT_MAX_CONVERSATIONS - 1),
    ])
  }

  const serialize = (list: AgentConversation[]): string | null =>
    safeStringify({
      version: AGENT_CONVERSATIONS_VERSION,
      activeId: resolvedActiveId,
      conversations: list,
    })
  let serialized = serialize(kept)
  while (serialized === null || serialized.length > AGENT_MAX_TOTAL_CHARS) {
    const dropIndex = findLastIndex(kept, (conversation) => conversation.id !== resolvedActiveId)
    if (dropIndex === -1) return null
    kept = kept.filter((_, index) => index !== dropIndex)
    serialized = serialize(kept)
  }
  if (!kept.some((conversation) => conversation.messages.length > 0)) return null
  return {
    version: AGENT_CONVERSATIONS_VERSION,
    activeId: resolvedActiveId,
    conversations: kept,
  }
}

export function parseAgentConversations(input: unknown): AgentConversationsDocument | null {
  if (!isRecord(input)) return null
  if (input.version !== AGENT_CONVERSATIONS_VERSION) return null
  if (!Array.isArray(input.conversations)) return null
  const byId = new Map<string, AgentConversation>()
  for (const rawConversation of input.conversations) {
    const conversation = sanitizeConversation(rawConversation)
    if (!conversation) continue
    const existing = byId.get(conversation.id)
    if (!existing || timestampValue(conversation.updatedAt) >= timestampValue(existing.updatedAt)) {
      byId.set(conversation.id, conversation)
    }
  }
  if (byId.size === 0) return null
  let activeId: string | null =
    isValidAgentConversationId(input.activeId) && byId.has(input.activeId) ? input.activeId : null
  if (!activeId) {
    activeId =
      sortAgentConversations([...byId.values()]).find(
        (conversation) => conversation.messages.length > 0,
      )?.id ?? null
  }
  if (!activeId) return null
  return capConversationDocument(activeId, [...byId.values()])
}

export function migrateLegacyAgentChat(input: unknown): AgentConversationsDocument | null {
  if (!isRecord(input)) return null
  if (input.version !== 1) return null
  const conversationId = input.conversationId
  if (!isValidAgentConversationId(conversationId)) return null
  if (!Array.isArray(input.messages)) return null
  const messages = sanitizeAgentMessages(input.messages)
  if (messages.length === 0) return null
  const updatedAt = sanitizeTimestamp(input.updatedAt) ?? EPOCH_ISO
  const createdAt = sanitizeTimestamp(input.createdAt) ?? updatedAt
  return capConversationDocument(conversationId, [
    {
      id: conversationId,
      title: deriveConversationTitle(messages),
      messages,
      createdAt,
      updatedAt,
    },
  ])
}

export function buildAgentConversationsDocument(
  activeId: string,
  conversations: readonly AgentConversation[],
): AgentConversationsDocument | null {
  if (!Array.isArray(conversations)) return null
  const byId = new Map<string, AgentConversation>()
  for (const rawConversation of conversations) {
    const conversation = sanitizeConversation(rawConversation)
    if (!conversation) continue
    const existing = byId.get(conversation.id)
    if (!existing || timestampValue(conversation.updatedAt) >= timestampValue(existing.updatedAt)) {
      byId.set(conversation.id, conversation)
    }
  }
  if (byId.size === 0) return null
  const list = [...byId.values()]
  let resolvedActiveId: string | null =
    isValidAgentConversationId(activeId) && byId.has(activeId) ? activeId : null
  if (!resolvedActiveId) {
    resolvedActiveId =
      sortAgentConversations(list).find((conversation) => conversation.messages.length > 0)?.id ??
      null
  }
  if (!resolvedActiveId) return null
  return capConversationDocument(resolvedActiveId, list)
}

export function loadAgentConversations(drafts: Record<string, unknown>): {
  document: AgentConversationsDocument | null
  migratedLegacy: boolean
} {
  if (!isRecord(drafts)) return { document: null, migratedLegacy: false }
  const current = parseAgentConversations(drafts[AGENT_CONVERSATIONS_STORAGE_KEY])
  if (current) return { document: current, migratedLegacy: false }
  const migrated = migrateLegacyAgentChat(drafts[AGENT_LEGACY_CHAT_STORAGE_KEY])
  if (migrated) return { document: migrated, migratedLegacy: true }
  return { document: null, migratedLegacy: false }
}

export function upsertAgentConversation(
  conversations: readonly AgentConversation[],
  conversationId: string,
  messages: unknown,
  now = new Date().toISOString(),
): { conversations: AgentConversation[]; changed: boolean } {
  const list = Array.isArray(conversations) ? conversations : []
  if (!isValidAgentConversationId(conversationId)) {
    return { conversations: [...list], changed: false }
  }
  const sanitizedMessages = sanitizeAgentMessages(messages)
  const existingIndex = list.findIndex((conversation) => conversation.id === conversationId)
  const existing = existingIndex >= 0 ? list[existingIndex] : undefined
  if (!existing && sanitizedMessages.length === 0) {
    return { conversations: [...list], changed: false }
  }
  const timestamp = sanitizeTimestamp(now) ?? new Date().toISOString()
  const title = existing?.title || deriveConversationTitle(sanitizedMessages)
  const messagesChanged =
    !existing || safeStringify(existing.messages) !== safeStringify(sanitizedMessages)
  if (existing && !messagesChanged && existing.title === title) {
    return { conversations: [...list], changed: false }
  }
  const nextConversation: AgentConversation = {
    id: conversationId,
    title,
    messages: sanitizedMessages,
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: messagesChanged ? timestamp : (existing?.updatedAt ?? timestamp),
  }
  const next =
    existingIndex >= 0
      ? list.map((conversation, index) =>
          index === existingIndex ? nextConversation : conversation,
        )
      : [...list, nextConversation]
  return { conversations: sortAgentConversations(next), changed: true }
}
