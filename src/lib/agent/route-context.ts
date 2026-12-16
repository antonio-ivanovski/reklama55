import type { AgentRequestContext } from '#/lib/agent/chat'
import type { Locale } from '#/lib/domain'
import { parseNumericAmount } from '#/lib/money'

const MAX_ID = 1_000_000_000
/** Mirrors `AGENT_CONVERSATION_ID_PATTERN` without pulling the chat runtime into browsing routes. */
const AGENT_THREAD_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/

export interface AgentSearchParams {
  ad?: number
  q?: string
  cat?: number
  city?: number
  priceFrom?: number
  priceTo?: number
}

export interface AgentPathInfo {
  full: boolean
  threadId?: string
  showFab: boolean
  isBrowsing: boolean
  isSearch: boolean
  adId?: number
}

export function isValidAgentThreadId(value: unknown): value is string {
  return typeof value === 'string' && AGENT_THREAD_ID_PATTERN.test(value)
}

function parseId(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value.trim())
        ? Number(value)
        : Number.NaN
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > MAX_ID) return undefined
  return parsed
}

function parsePrice(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? (parseNumericAmount(value) ?? Number.NaN)
        : Number.NaN
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_ID) return undefined
  return parsed
}

/** Validates the flat `/${locale}/agent` search params shared by both chat routes. */
export function validateAgentSearch(search: Record<string, unknown>): AgentSearchParams {
  const params: AgentSearchParams = {}
  const ad = parseId(search.ad)
  if (ad !== undefined) params.ad = ad
  if (typeof search.q === 'string') {
    const q = search.q.trim().slice(0, 80)
    if (q) params.q = q
  }
  const cat = parseId(search.cat)
  if (cat !== undefined) params.cat = cat
  const city = parseId(search.city)
  if (city !== undefined) params.city = city
  const priceFrom = parsePrice(search.priceFrom)
  if (priceFrom !== undefined) params.priceFrom = priceFrom
  const priceTo = parsePrice(search.priceTo)
  if (priceTo !== undefined) params.priceTo = priceTo
  return params
}

/** Converts validated full-route search params into the assistant request context. */
export function agentContextFromSearch(search: AgentSearchParams): AgentRequestContext | undefined {
  const context: AgentRequestContext = {}
  const searchContext: NonNullable<AgentRequestContext['search']> = {}
  if (search.q !== undefined) searchContext.q = search.q
  if (search.cat !== undefined) searchContext.cat = search.cat
  if (search.city !== undefined) searchContext.city = search.city
  if (search.priceFrom !== undefined) searchContext.priceFrom = search.priceFrom
  if (search.priceTo !== undefined) searchContext.priceTo = search.priceTo
  if (search.ad !== undefined) context.adId = search.ad
  if (Object.keys(searchContext).length > 0) context.search = searchContext
  return context.adId === undefined && context.search === undefined ? undefined : context
}

/** Encodes an assistant request context into validated route search params. */
export function agentSearchParamsFromContext(
  context: AgentRequestContext | undefined,
): AgentSearchParams {
  if (!context) return {}
  return validateAgentSearch({
    ad: context.adId,
    q: context.search?.q,
    cat: context.search?.cat,
    city: context.search?.city,
    priceFrom: context.search?.priceFrom,
    priceTo: context.search?.priceTo,
  })
}

function localeRelativePath(locale: Locale, pathname: string): string | null {
  const prefix = `/${locale}`
  if (pathname === prefix) return ''
  if (!pathname.startsWith(`${prefix}/`)) return null
  const rest = pathname.slice(prefix.length)
  const trimmed = rest.replace(/\/+$/, '')
  return trimmed === '' ? '' : trimmed
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

/**
 * Classifies a locale pathname for the persistent assistant host. The full chat
 * routes are `/{locale}/agent` and `/{locale}/agent/{threadId}`; the playground
 * stays a normal page and never shows the FAB.
 */
export function resolveAgentPath(locale: Locale, pathname: string): AgentPathInfo {
  const rest = localeRelativePath(locale, pathname)
  if (rest === null) {
    return { full: false, showFab: false, isBrowsing: false, isSearch: false }
  }
  if (rest === '') {
    return { full: false, showFab: true, isBrowsing: true, isSearch: false }
  }
  if (rest === '/agent') {
    return { full: true, showFab: false, isBrowsing: false, isSearch: false }
  }
  if (rest.startsWith('/agent/')) {
    const parts = rest.slice('/agent/'.length).split('/')
    if (parts.length === 1) {
      const segment = decodeSegment(parts[0] ?? '')
      if (segment !== null && segment !== 'playground' && isValidAgentThreadId(segment)) {
        return {
          full: true,
          threadId: segment,
          showFab: false,
          isBrowsing: false,
          isSearch: false,
        }
      }
    }
    return { full: false, showFab: false, isBrowsing: false, isSearch: false }
  }
  if (
    rest === '/account' ||
    rest.startsWith('/account/') ||
    rest === '/post' ||
    rest.startsWith('/post/')
  ) {
    return { full: false, showFab: false, isBrowsing: false, isSearch: false }
  }
  if (rest === '/search') {
    return { full: false, showFab: true, isBrowsing: true, isSearch: true }
  }
  if (rest.startsWith('/ad/')) {
    const parts = rest.slice('/ad/'.length).split('/')
    if (parts.length === 1) {
      const segment = decodeSegment(parts[0] ?? '')
      if (segment !== null) {
        const id = Number(segment)
        if (Number.isInteger(id) && id > 0 && id <= MAX_ID) {
          return {
            full: false,
            showFab: true,
            isBrowsing: true,
            isSearch: false,
            adId: id,
          }
        }
      }
    }
  }
  return { full: false, showFab: true, isBrowsing: true, isSearch: false }
}

export function isFullAgentChatPath(locale: Locale, pathname: string): boolean {
  return resolveAgentPath(locale, pathname).full
}

/** Builds the mini-chat context from the current validated browsing route. */
export function agentContextForBrowsing(
  info: AgentPathInfo,
  search: Record<string, unknown>,
): AgentRequestContext | undefined {
  if (!info.isBrowsing) return undefined
  if (info.adId !== undefined) return { adId: info.adId }
  if (!info.isSearch) return undefined
  return agentContextFromSearch(validateAgentSearch({ ...search, ad: undefined }))
}
