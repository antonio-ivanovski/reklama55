import type { SearchPageResult } from '#/lib/domain'

export interface ActiveSearchStream {
  criteriaKey: string
  appendBatch: (batch: SearchPageResult) => Promise<void> | void
}

let activeStream: ActiveSearchStream | null = null

/** Registers the mounted search page's active stream for page WebMCP continuation. */
export function registerActiveSearchStream(stream: ActiveSearchStream): () => void {
  activeStream = stream
  return () => {
    if (activeStream === stream) activeStream = null
  }
}

export function getActiveSearchStream(): ActiveSearchStream | null {
  return activeStream
}

export function getActiveSearchCriteriaKey(): string | null {
  return activeStream?.criteriaKey ?? null
}

/**
 * Appends a server-fetched continuation batch to the visible search page when
 * the mounted stream still matches the cursor's canonical criteria.
 */
export async function appendToActiveSearchStream(
  criteriaKey: string,
  batch: SearchPageResult,
): Promise<boolean> {
  const current = activeStream
  if (!current || current.criteriaKey !== criteriaKey) return false
  await current.appendBatch(batch)
  return true
}
