import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

import type { RowEnrichment } from '#/lib/domain'

import { enrichmentQueryKey, useRowEnrichments } from './use-row-enrichments'

type RequestEnrichment = (id: number) => void

const RequestEnrichmentContext = createContext<RequestEnrichment | null>(null)
const EMPTY_INITIAL_ENRICHMENTS: Record<string, RowEnrichment> = {}

/**
 * Provides a shared visibility-driven enrichment batcher to every card in a
 * page (rows, grid cards, home/hub/related cards). Only cards near/inside the
 * viewport request detail enrichment, and results share one query cache.
 */
export function RowEnrichmentProvider({
  initial = EMPTY_INITIAL_ENRICHMENTS,
  children,
}: {
  initial?: Record<string, RowEnrichment>
  children: ReactNode
}) {
  const { requestEnrichment } = useRowEnrichments(initial)
  return (
    <RequestEnrichmentContext.Provider value={requestEnrichment}>
      {children}
    </RequestEnrichmentContext.Provider>
  )
}

/**
 * Observes the wrapper element and requests enrichment for an ad as it nears
 * the viewport. SSR-provided or cached enrichments resolve immediately.
 */
export function useLazyRowEnrichment(adId: number, initialEnrichment?: RowEnrichment) {
  const queryClient = useQueryClient()
  const requestEnrichment = useContext(RequestEnrichmentContext)
  const key = enrichmentQueryKey(adId)
  const cachedInitial = queryClient.getQueryData<RowEnrichment | null>(key) ?? initialEnrichment
  const query = useQuery<RowEnrichment | null>({
    queryKey: key,
    queryFn: () => Promise.resolve(null),
    enabled: false,
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
    ...(cachedInitial !== undefined ? { initialData: cachedInitial } : {}),
  })
  const data = query.data
  const enrichment = data ?? initialEnrichment ?? null
  const hasResolved = data !== undefined || initialEnrichment !== undefined
  const [triggered, setTriggered] = useState(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (hasResolved || triggered || !requestEnrichment) return undefined
    const trigger = () => {
      setTriggered(true)
      requestEnrichment(adId)
    }
    if (typeof IntersectionObserver === 'undefined') {
      trigger()
      return undefined
    }
    const node = wrapperRef.current
    if (!node) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            trigger()
            observer.disconnect()
            break
          }
        }
      },
      { rootMargin: '400px' },
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
    }
  }, [adId, hasResolved, requestEnrichment, triggered])

  return {
    ref: wrapperRef,
    enrichment: enrichment ?? null,
    loading: !enrichment && !hasResolved && triggered,
  }
}
