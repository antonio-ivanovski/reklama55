/** Window event asking the persistent `AgentHost` to open the mini assistant. */
export const OPEN_ASSISTANT_EVENT = 'reklama55:open-assistant'

export interface OpenAssistantDetail {
  /** Text placed in the composer for the user to review; never auto-sent. */
  prompt?: string
}

/**
 * Opens the mini assistant in place. Returns true when a mounted host accepted
 * the request, so callers keep their link navigation as the fallback.
 */
export function openAssistant(detail: OpenAssistantDetail = {}): boolean {
  if (typeof window === 'undefined') return false
  const event = new CustomEvent<OpenAssistantDetail>(OPEN_ASSISTANT_EVENT, {
    detail,
    cancelable: true,
  })
  return !window.dispatchEvent(event)
}

export function isOpenAssistantEvent(event: Event): event is CustomEvent<OpenAssistantDetail> {
  return event.type === OPEN_ASSISTANT_EVENT && event instanceof CustomEvent
}
