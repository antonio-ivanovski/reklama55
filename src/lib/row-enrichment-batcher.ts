import type { RowEnrichment } from './domain'

export const ROW_ENRICHMENT_BATCH_SIZE = 6
export const ROW_ENRICHMENT_BATCH_DELAY_MS = 60
export const ROW_ENRICHMENT_MAX_RETRIES = 1

export interface RowEnrichmentBatcherOptions {
  batchSize?: number
  delayMs?: number
  maxRetries?: number
  getCached: (id: number) => RowEnrichment | null | undefined
  setCached: (id: number, value: RowEnrichment | null) => void
  fetchEnrichments: (ids: number[]) => Promise<Record<string, RowEnrichment>>
  onError?: (error: unknown) => void
}

export interface RowEnrichmentBatcher {
  request: (id: number) => void
  markAttempted: (id: number) => void
  flush: () => Promise<void>
  resume: () => void
  dispose: () => void
}

/**
 * Queues row enrichment ids into fixed-size batches. After every batch (success
 * or failure) a non-empty queue schedules the next flush, so more rows than one
 * batch entering the viewport together all enrich. Failed batches retry each id
 * once before resolving it to `null`; missing ids resolve to `null` immediately.
 */
export function createRowEnrichmentBatcher(
  options: RowEnrichmentBatcherOptions,
): RowEnrichmentBatcher {
  const batchSize = options.batchSize ?? ROW_ENRICHMENT_BATCH_SIZE
  const delayMs = options.delayMs ?? ROW_ENRICHMENT_BATCH_DELAY_MS
  const maxRetries = options.maxRetries ?? ROW_ENRICHMENT_MAX_RETRIES
  const queue: number[] = []
  const pending = new Set<number>()
  const attempted = new Set<number>()
  const retries = new Map<number, number>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false
  let disposed = false

  function schedule(): void {
    if (disposed || running || timer !== null || queue.length === 0) return
    timer = setTimeout(() => {
      timer = null
      void flush()
    }, delayMs)
  }

  async function flush(): Promise<void> {
    if (disposed || running) return
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    running = true
    const batch: number[] = []
    while (queue.length > 0 && batch.length < batchSize) {
      const id = queue.shift()
      if (id === undefined) continue
      if (pending.has(id) || attempted.has(id)) continue
      const cached = options.getCached(id)
      if (cached !== undefined) {
        attempted.add(id)
        continue
      }
      pending.add(id)
      batch.push(id)
    }
    if (batch.length === 0) {
      running = false
      schedule()
      return
    }

    try {
      const found = await options.fetchEnrichments(batch)
      for (const id of batch) {
        const enrichment = found[String(id)]
        if (enrichment) {
          options.setCached(id, enrichment)
        } else {
          // Missing/failed ads resolve to null so rows stop showing skeletons.
          options.setCached(id, null)
        }
        attempted.add(id)
        pending.delete(id)
        retries.delete(id)
      }
    } catch (error) {
      options.onError?.(error)
      for (const id of batch) {
        pending.delete(id)
        const retryCount = retries.get(id) ?? 0
        if (retryCount < maxRetries) {
          retries.set(id, retryCount + 1)
          queue.push(id)
        } else {
          retries.delete(id)
          attempted.add(id)
          options.setCached(id, null)
        }
      }
    } finally {
      running = false
    }
    schedule()
  }

  function request(id: number): void {
    if (disposed) return
    if (pending.has(id) || attempted.has(id)) return
    if (options.getCached(id) !== undefined) return
    if (queue.includes(id)) return
    queue.push(id)
    schedule()
  }

  function markAttempted(id: number): void {
    attempted.add(id)
  }

  function resume(): void {
    disposed = false
  }

  function dispose(): void {
    disposed = true
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    queue.length = 0
  }

  return { request, markAttempted, flush, resume, dispose }
}
