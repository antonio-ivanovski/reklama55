import { toolError } from '#/lib/agent/format'

const PROTECTED_ROUTE_SEGMENTS = new Set(['post', 'account'])

const UNSAVED_FORM_MESSAGE =
  'This page has unsaved form changes. Finish or leave the page with its own buttons before using assistant actions.'
const MANUAL_SAVE_MESSAGE =
  'Saving from the assistant is unavailable here. Open the listing page and use its Save button instead.'

export interface AgentSessionStateLike {
  authenticated: boolean
}

export interface GlobalAgentToolAvailability {
  searchAds: boolean
  openAd: boolean
  toggleSaved: boolean
  compareAds: boolean
}

export type GlobalAgentAction = 'navigation' | 'save' | 'compare'

function pathSegments(pathname: string): string[] {
  const path = pathname.split(/[?#]/, 1)[0] ?? ''
  const segments: string[] = []
  for (const raw of path.split('/')) {
    if (!raw) continue
    let segment = raw
    try {
      segment = decodeURIComponent(raw)
    } catch {
      // Keep the raw segment when it is not valid percent-encoding.
    }
    segments.push(segment.toLowerCase())
  }
  return segments
}

/**
 * True for posting/edit and account routes in any locale, including nested
 * paths. The leading locale segment is optional so `/post` and `/mk/post/42`
 * are both protected.
 */
export function isProtectedAgentRoute(pathname: string): boolean {
  const segments = pathSegments(pathname)
  const first = segments[0]
  if (first !== undefined && PROTECTED_ROUTE_SEGMENTS.has(first)) return true
  const routeSegment = segments[1]
  return routeSegment !== undefined && PROTECTED_ROUTE_SEGMENTS.has(routeSegment)
}

/** Only an explicit unauthenticated session is treated as a confirmed guest. */
export function isConfirmedGuest(session: AgentSessionStateLike | null | undefined): boolean {
  return session?.authenticated === false
}

export function globalAgentToolAvailability(options: {
  pathname: string
  hydrated: boolean
  session: AgentSessionStateLike | null | undefined
}): GlobalAgentToolAvailability {
  if (isProtectedAgentRoute(options.pathname)) {
    return { searchAds: false, openAd: false, toggleSaved: false, compareAds: false }
  }
  return {
    searchAds: true,
    openAd: true,
    toggleSaved: options.hydrated && isConfirmedGuest(options.session),
    compareAds: options.hydrated,
  }
}

/**
 * Live pre-action check for pending async tool calls. Route protection wins
 * over everything; local saves additionally require a confirmed guest session.
 */
export function assertGlobalAgentActionAllowed(
  action: GlobalAgentAction,
  options: {
    pathname: string
    session?: AgentSessionStateLike | null
  },
): void {
  if (isProtectedAgentRoute(options.pathname)) {
    throw toolError(UNSAVED_FORM_MESSAGE, 'UNSAVED_CHANGES', false)
  }
  if (action === 'save' && !isConfirmedGuest(options.session)) {
    throw toolError(MANUAL_SAVE_MESSAGE, 'MANUAL_ACTION_REQUIRED', false)
  }
}
