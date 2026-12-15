import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'

import type { RowEnrichment } from '#/lib/domain'
import { getRowEnrichments } from '#/server/public.functions'

export const ROW_ENRICHMENT_BATCH_SIZE = 6
export const ROW_ENRICHMENT_BATCH_DELAY_MS = 60

export function enrichmentQueryKey(id: number) {
  return ['row-enrichment', id] as const
}

export function useRowEnrichments(initial: Record<string, RowEnrichment>) {
  const queryClient = useQueryClient()
  const queueRef = useRef<number[]>([])
  const pendingRef = useRef(new Set<number>())
  const attemptedRef = useRef(new Set<number>())
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    for (const [rawId, enrichment] of Object.entries(initial)) {
      const id = Number(rawId)
      if (!Number.isInteger(id)) continue
      queryClient.setQueryData(enrichmentQueryKey(id), enrichment)
      attemptedRef.current.add(id)
    }
  }, [initial, queryClient])

  useEffect(
    () => () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = null
    },
    [],
  )

  const flush = useCallback(async () => {
    timerRef.current = null
    const batch: number[] = []
    while (queueRef.current.length > 0 && batch.length < ROW_ENRICHMENT_BATCH_SIZE) {
      const id = queueRef.current.shift()
      if (id === undefined) continue
      if (pendingRef.current.has(id) || attemptedRef.current.has(id)) continue
      const cached = queryClient.getQueryData<RowEnrichment | null>(enrichmentQueryKey(id))
      if (cached !== undefined) {
        attemptedRef.current.add(id)
        continue
      }
      pendingRef.current.add(id)
      batch.push(id)
    }
    if (batch.length === 0) return

    try {
      const response = await getRowEnrichments({ data: { ids: batch } })
      const found: Record<string, RowEnrichment> = response.enrichments
      for (const id of batch) {
        const enrichment = found[String(id)]
        if (enrichment) {
          queryClient.setQueryData(enrichmentQueryKey(id), enrichment)
        } else {
          // Missing/failed ads resolve to null so rows stop showing skeletons.
          queryClient.setQueryData(enrichmentQueryKey(id), null)
        }
        attemptedRef.current.add(id)
        pendingRef.current.delete(id)
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'row enrichment batch failed',
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      for (const id of batch) {
        attemptedRef.current.add(id)
        pendingRef.current.delete(id)
        queryClient.setQueryData(enrichmentQueryKey(id), null)
      }
    }
  }, [queryClient])

  const requestEnrichment = useCallback(
    (id: number) => {
      if (pendingRef.current.has(id) || attemptedRef.current.has(id)) return
      if (queryClient.getQueryData(enrichmentQueryKey(id)) !== undefined) return
      if (queueRef.current.includes(id)) return
      queueRef.current.push(id)
      if (timerRef.current === null) {
        timerRef.current = setTimeout(() => {
          void flush()
        }, ROW_ENRICHMENT_BATCH_DELAY_MS)
      }
    },
    [flush, queryClient],
  )

  return { requestEnrichment }
}
