import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'

import type { RowEnrichment } from '#/lib/domain'
import {
  createRowEnrichmentBatcher,
  ROW_ENRICHMENT_BATCH_DELAY_MS,
  ROW_ENRICHMENT_BATCH_SIZE,
} from '#/lib/row-enrichment-batcher'
import { getRowEnrichments } from '#/server/public.functions'

export { ROW_ENRICHMENT_BATCH_DELAY_MS, ROW_ENRICHMENT_BATCH_SIZE }

export function enrichmentQueryKey(id: number) {
  return ['row-enrichment', id] as const
}

export function useRowEnrichments(initial: Record<string, RowEnrichment>) {
  const queryClient = useQueryClient()
  const [batcher] = useState(() =>
    createRowEnrichmentBatcher({
      getCached: (id) => queryClient.getQueryData<RowEnrichment | null>(enrichmentQueryKey(id)),
      setCached: (id, value) => queryClient.setQueryData(enrichmentQueryKey(id), value),
      fetchEnrichments: async (ids) => {
        const response = await getRowEnrichments({ data: { ids } })
        return response.enrichments
      },
      onError: (error) => {
        console.error(
          JSON.stringify({
            message: 'row enrichment batch failed',
            error: error instanceof Error ? error.message : String(error),
          }),
        )
      },
    }),
  )

  useEffect(() => {
    for (const [rawId, enrichment] of Object.entries(initial)) {
      const id = Number(rawId)
      if (!Number.isInteger(id)) continue
      queryClient.setQueryData(enrichmentQueryKey(id), enrichment)
      batcher.markAttempted(id)
    }
  }, [initial, queryClient, batcher])

  useEffect(() => {
    batcher.resume()
    return () => {
      batcher.dispose()
    }
  }, [batcher])

  const requestEnrichment = useCallback((id: number) => batcher.request(id), [batcher])

  return { requestEnrichment }
}
