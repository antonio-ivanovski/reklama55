/** Distance from the bottom that still counts as "at the latest message". */
export const SCROLL_EDGE_THRESHOLD = 24

export interface ScrollSnapshot {
  top: number
  height: number
}

/**
 * Auto-follow only while the reader stays at the bottom. Programmatic pinning
 * only ever moves `scrollTop` down, so an upward move without the content
 * shrinking is the reader scrolling away (even a few pixels); following
 * resumes once they reach the bottom or scroll down to within the threshold.
 */
export function scrollFollowDecision(
  previous: ScrollSnapshot,
  current: ScrollSnapshot & { client: number },
): 'stick' | 'release' | 'keep' {
  const distance = current.height - current.top - current.client
  if (distance <= 1) return 'stick'
  if (current.top < previous.top && current.height >= previous.height) return 'release'
  if (current.top > previous.top && distance < SCROLL_EDGE_THRESHOLD) return 'stick'
  return 'keep'
}
